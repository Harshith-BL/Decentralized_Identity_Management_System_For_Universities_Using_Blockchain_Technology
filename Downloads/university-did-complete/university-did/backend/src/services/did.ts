import { Wallet, verifyMessage } from "ethers";
import { env } from "../config";

/** The university's did:ethr, derived from its signing key. */
export function issuerDid(): string {
  const address = new Wallet(env.UNIVERSITY_PRIVATE_KEY).address;
  return `did:ethr:${env.DID_NETWORK}:${address}`;
}

export const DID_REGEX = /^did:ethr:(?:[a-z0-9_]+(?::[a-z0-9_]+)?:)?0x[0-9a-fA-F]{40}$/;

/** Address part of a did:ethr string (the last segment). */
export function addressFromDid(did: string): string {
  return did.split(":").pop() as string;
}

/**
 * The exact text a wallet signs to prove it controls the DID during onboarding.
 * The wallet app builds the identical string, so keep both in sync.
 */
export function linkMessage(did: string, enrollmentNumber: string, otp: string): string {
  return `University DID link\nDID: ${did}\nEnrollment: ${enrollmentNumber}\nCode: ${otp}`;
}

/** True if `signature` over `message` was produced by the key behind the DID. */
export function signatureProvesDid(did: string, message: string, signature: string): boolean {
  try {
    return verifyMessage(message, signature).toLowerCase() === addressFromDid(did).toLowerCase();
  } catch {
    return false;
  }
}
