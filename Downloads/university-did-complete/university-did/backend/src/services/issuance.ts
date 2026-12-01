import { anchorOnChain, revokeOnChain } from "../chain";
import { env } from "../config";
import { db } from "../db";
import { HttpError } from "../errors";
import { audit } from "./audit";
import { CredentialType, MarksheetExtra, issueCredentialJwt, issueSdJwtCredential, makeSigner } from "./credentials";
import { issuerDid } from "./did";

/**
 * Issue a credential: sign it, anchor its hash on-chain, log hash + metadata in the database, write the audit entry.
 * The credential itself (`token`) is returned to the caller for delivery and is NOT stored here.
 * Used by the admin API and by the demo seed script so both behave identically.
 */
export async function issueAndRecord(a: { studentId: string; type: CredentialType; extra?: MarksheetExtra; format?: "sd_jwt" | "jwt_vc"; actorEmail: string }) {
  const student = await db.student.findUnique({ where: { id: a.studentId } });
  if (!student) throw new HttpError(404, "Student not found");
  if (!student.did) throw new HttpError(409, "Student has not linked a DID yet (onboarding incomplete)", "NO_DID");
  if (a.type === "DEGREE" && !student.graduationYear) throw new HttpError(409, "Student has no graduation year; cannot issue a degree", "NOT_GRADUATED");

  const did = issuerDid();
  const issue = (a.format ?? "sd_jwt") === "sd_jwt" ? issueSdJwtCredential : issueCredentialJwt;
  const vc = await issue({ type: a.type, student, extra: a.extra, issuerDid: did, signer: makeSigner(env.UNIVERSITY_PRIVATE_KEY) });

  const anchorTxHash = await anchorOnChain(vc.hash);
  const row = await db.issuedCredential.create({
    data: { studentId: student.id, type: a.type, credentialHash: vc.hash, issuerDid: did, expiresAt: vc.expiresAt, anchorTxHash },
  });
  await audit(a.actorEmail, "CREDENTIAL_ISSUED", "IssuedCredential", row.id, { type: a.type, enrollmentNumber: student.enrollmentNumber, credentialHash: vc.hash });
  return { row, token: vc.jwt, student };
}

/** Revoke on-chain, mark the log row, write the audit entry. */
export async function revokeAndRecord(id: string, reason: string, actorEmail: string) {
  const cred = await db.issuedCredential.findUnique({ where: { id } });
  if (!cred) throw new HttpError(404, "Credential not found");
  if (cred.revoked) throw new HttpError(409, "Credential already revoked");
  const revokeTxHash = await revokeOnChain(cred.credentialHash);
  const updated = await db.issuedCredential.update({ where: { id }, data: { revoked: true, revokedAt: new Date(), revokeReason: reason, revokeTxHash } });
  await audit(actorEmail, "CREDENTIAL_REVOKED", "IssuedCredential", id, { reason, credentialHash: cred.credentialHash });
  return updated;
}
