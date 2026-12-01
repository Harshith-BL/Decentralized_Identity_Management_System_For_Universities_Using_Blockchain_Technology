import crypto from "crypto";
import { ES256KSigner, Signer, createJWT } from "did-jwt";
import { createVerifiableCredentialJwt } from "did-jwt-vc";
import { getBytes, keccak256, toUtf8Bytes } from "ethers";
import { createDisclosures, serializeSdJwt } from "./sdjwt";

export const CREDENTIAL_TYPES = ["DEGREE", "MARKSHEET", "STUDENT_ID", "BONAFIDE"] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

const VC_TYPE_NAME: Record<CredentialType, string> = {
  DEGREE: "UniversityDegreeCredential",
  MARKSHEET: "SemesterMarksheetCredential",
  STUDENT_ID: "StudentIdCredential",
  BONAFIDE: "BonafideCertificateCredential",
};

/** Validity in days; null = does not expire. */
const VALIDITY_DAYS: Record<CredentialType, number | null> = {
  DEGREE: null,
  MARKSHEET: null,
  STUDENT_ID: 365,
  BONAFIDE: 90,
};

export interface StudentRecord {
  did: string | null;
  fullName: string;
  enrollmentNumber: string;
  program: string;
  department: string;
  admissionYear: number;
  graduationYear: number | null;
  cgpa: number;
}

export interface MarksheetExtra {
  semester?: number;
  sgpa?: number;
  subjects?: { code: string; name: string; marks: number; maxMarks: number }[];
}

export function buildSubject(type: CredentialType, s: StudentRecord, extra: MarksheetExtra = {}) {
  const base = { id: s.did, fullName: s.fullName, enrollmentNumber: s.enrollmentNumber };
  switch (type) {
    case "DEGREE":
      return {
        ...base,
        degree: s.program,
        department: s.department,
        graduationYear: s.graduationYear,
        cgpa: s.cgpa,
        result: "PASS",
      };
    case "MARKSHEET":
      return {
        ...base,
        program: s.program,
        semester: extra.semester,
        sgpa: extra.sgpa,
        subjects: extra.subjects ?? [],
        result: "PASS",
      };
    case "STUDENT_ID":
      return { ...base, program: s.program, department: s.department, admissionYear: s.admissionYear, status: "ACTIVE" };
    case "BONAFIDE":
      return {
        ...base,
        program: s.program,
        department: s.department,
        admissionYear: s.admissionYear,
        statement: "is a bonafide student of this university",
      };
  }
}

export function makeSigner(privateKeyHex: string): Signer {
  return ES256KSigner(getBytes(privateKeyHex), true);
}

export interface IssuedVc {
  jwt: string;
  hash: string;
  jti: string;
  expiresAt: Date | null;
}

/** Build and sign a W3C VC in JWT format with the university key. */
export async function issueCredentialJwt(args: {
  type: CredentialType;
  student: StudentRecord;
  extra?: MarksheetExtra;
  issuerDid: string;
  signer: Signer;
  now?: Date;
}): Promise<IssuedVc> {
  const { type, student, extra, issuerDid, signer } = args;
  if (!student.did) throw new Error("Student has no linked DID");
  const now = args.now ?? new Date();
  const days = VALIDITY_DAYS[type];
  const expiresAt = days ? new Date(now.getTime() + days * 86400_000) : null;
  const jti = `urn:uuid:${crypto.randomUUID()}`;

  const payload: any = {
    sub: student.did,
    jti,
    nbf: Math.floor(now.getTime() / 1000),
    vc: {
      "@context": ["https://www.w3.org/2018/credentials/v1"],
      type: ["VerifiableCredential", VC_TYPE_NAME[type]],
      credentialSubject: buildSubject(type, student, extra),
    },
  };
  if (expiresAt) payload.exp = Math.floor(expiresAt.getTime() / 1000);

  const jwt = await createVerifiableCredentialJwt(payload, { did: issuerDid, signer, alg: "ES256K-R" });
  return { jwt, hash: hashCredential(jwt), jti, expiresAt };
}

/**
 * keccak256 of the issuer-signed JWT: this is what is anchored on-chain.
 * For an SD-JWT only the part before the first "~" is hashed, so the hash is the same
 * no matter which disclosures the holder chooses to show.
 */
export function hashCredential(token: string): string {
  return keccak256(toUtf8Bytes(token.split("~")[0]));
}

/* ------------------------------------------------------------------ */
/* Selective-disclosure (SD-JWT) credentials                           */
/* ------------------------------------------------------------------ */

/** CGPA / SGPA thresholds the issuer pre-computes so a student can prove "at least X" without the exact value. */
export const THRESHOLDS = [6, 7, 7.5, 8, 9];
export const thresholdClaim = (prefix: "cgpa" | "sgpa", t: number) => `${prefix}_gte_${String(t).replace(".", "_")}`;

const thresholdClaims = (prefix: "cgpa" | "sgpa", value: number) => Object.fromEntries(THRESHOLDS.map((t) => [thresholdClaim(prefix, t), value >= t]));

/** Claims a verifier may ask for, per credential type (also used to validate requests). */
export const CLAIMS_BY_TYPE: Record<string, string[]> = {
  UniversityDegreeCredential: ["degreeCompleted", ...THRESHOLDS.map((t) => thresholdClaim("cgpa", t)), "cgpa", "fullName", "enrollmentNumber", "degree", "department", "graduationYear", "result"],
  SemesterMarksheetCredential: ["semesterPassed", ...THRESHOLDS.map((t) => thresholdClaim("sgpa", t)), "sgpa", "semester", "subjects", "fullName", "enrollmentNumber", "program", "result"],
  StudentIdCredential: ["fullName", "enrollmentNumber", "program", "department", "admissionYear", "status"],
  BonafideCertificateCredential: ["fullName", "enrollmentNumber", "program", "department", "admissionYear", "statement"],
};

export function buildSdClaims(type: CredentialType, s: StudentRecord, extra: MarksheetExtra = {}): Record<string, unknown> {
  const sub = buildSubject(type, s, extra) as Record<string, unknown>;
  const { id: _id, ...fields } = sub;
  void _id;
  if (type === "DEGREE") {
    const { degree, ...rest } = fields as any;
    return { ...rest, degree, degreeCompleted: true, ...thresholdClaims("cgpa", s.cgpa) };
  }
  if (type === "MARKSHEET") return { ...fields, semesterPassed: true, ...thresholdClaims("sgpa", extra.sgpa ?? 0) };
  return fields;
}

/**
 * Issues an SD-JWT credential. Only iss/sub/dates/jti/vct stay visible; every other claim
 * (including the derived "CGPA >= x" claims) is hidden behind a salted digest.
 */
export async function issueSdJwtCredential(args: {
  type: CredentialType;
  student: StudentRecord;
  extra?: MarksheetExtra;
  issuerDid: string;
  signer: Signer;
  now?: Date;
}): Promise<IssuedVc> {
  const { type, student, extra, issuerDid, signer } = args;
  if (!student.did) throw new Error("Student has no linked DID");
  const now = args.now ?? new Date();
  const days = VALIDITY_DAYS[type];
  const expiresAt = days ? new Date(now.getTime() + days * 86400_000) : null;
  const jti = `urn:uuid:${crypto.randomUUID()}`;

  const claims = buildSdClaims(type, student, extra);
  const { visible, sd, disclosures } = createDisclosures(claims, Object.keys(claims));

  const payload: Record<string, unknown> = {
    ...visible,
    sub: student.did,
    jti,
    vct: VC_TYPE_NAME[type],
    iat: Math.floor(now.getTime() / 1000),
    nbf: Math.floor(now.getTime() / 1000),
    _sd: sd,
    _sd_alg: "sha-256",
  };
  if (expiresAt) payload.exp = Math.floor(expiresAt.getTime() / 1000);

  const issuerJwt = await createJWT(payload as any, { issuer: issuerDid, signer, alg: "ES256K-R" }, { typ: "vc+sd-jwt" } as any);
  return { jwt: serializeSdJwt(issuerJwt, disclosures), hash: hashCredential(issuerJwt), jti, expiresAt };
}
