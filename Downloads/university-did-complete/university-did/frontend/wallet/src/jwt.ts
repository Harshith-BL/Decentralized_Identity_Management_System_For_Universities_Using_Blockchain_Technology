import { hashJwt } from "./identity";
import { isSdJwt, resolveClaims, splitSdJwt } from "./sdjwt";
import type { StoredCredential } from "./vault";

function b64urlToString(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Decodes a VC-JWT payload for DISPLAY. Signature checking is done by the verifier. */
export function decodeJwtPayload(jwt: string): any {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error("Not a valid credential (JWT) format.");
  return JSON.parse(b64urlToString(parts[1]));
}

/** Turns a received JWT into the record we store. Rejects credentials meant for someone else. */
export function toStoredCredential(token: string, myDid: string): StoredCredential {
  token = token.trim();
  if (isSdJwt(token)) return toStoredSdCredential(token, myDid);
  const jwt = token;
  const p = decodeJwtPayload(jwt);
  const vc = p.vc;
  if (!vc?.type?.includes("VerifiableCredential") || !vc.credentialSubject) throw new Error("This is not a Verifiable Credential.");
  if (String(p.sub).toLowerCase() !== myDid.toLowerCase()) throw new Error("This credential was issued to a different DID, so it cannot be added to this wallet.");
  if (!String(p.iss ?? "").startsWith("did:ethr:")) throw new Error("Unsupported issuer.");
  return {
    id: p.jti ?? hashJwt(jwt),
    jwt,
    hash: hashJwt(jwt),
    type: vc.type[vc.type.length - 1],
    issuer: p.iss,
    subject: vc.credentialSubject,
    issuedAt: new Date((p.nbf ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    expiresAt: p.exp ? new Date(p.exp * 1000).toISOString() : null,
    claimedAt: new Date().toISOString(),
  };
}

export const TYPE_LABELS: Record<string, string> = {
  UniversityDegreeCredential: "Degree Certificate",
  SemesterMarksheetCredential: "Semester Marksheet",
  StudentIdCredential: "Student ID",
  BonafideCertificateCredential: "Bonafide Certificate",
};

const STANDARD = new Set(["iss", "sub", "nbf", "iat", "exp", "jti", "vct"]);

/** SD-JWT credential: the wallet holds ALL disclosures and decides later which ones to show. */
function toStoredSdCredential(token: string, myDid: string): StoredCredential {
  const { jwt, disclosures } = splitSdJwt(token);
  const p = decodeJwtPayload(jwt);
  if (!p.vct) throw new Error("This is not a supported credential.");
  if (String(p.sub).toLowerCase() !== myDid.toLowerCase()) throw new Error("This credential was issued to a different DID, so it cannot be added to this wallet.");
  if (!String(p.iss ?? "").startsWith("did:ethr:")) throw new Error("Unsupported issuer.");
  const { claims } = resolveClaims(p, disclosures); // throws if any disclosure does not match the signed digests
  const subject = Object.fromEntries(Object.entries(claims).filter(([k]) => !STANDARD.has(k)));
  return {
    id: p.jti ?? hashJwt(jwt),
    jwt: token,
    hash: hashJwt(jwt),
    type: p.vct,
    issuer: p.iss,
    subject,
    issuedAt: new Date((p.nbf ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    expiresAt: p.exp ? new Date(p.exp * 1000).toISOString() : null,
    claimedAt: new Date().toISOString(),
    format: "sd_jwt",
  };
}
