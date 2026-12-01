import { api } from "@did/ui";
import { SigningKey, Wallet, keccak256, solidityPacked, toUtf8Bytes } from "ethers";

/** Normalises and validates a 12-word BIP39 phrase. Throws on bad words or checksum. */
export function walletFromMnemonic(phrase: string) {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (words.length !== 12) throw new Error("The recovery phrase must be exactly 12 words.");
  return Wallet.fromPhrase(words.join(" "));
}

export async function fetchDidNetwork(): Promise<string> {
  const c = await api<{ chain: { didNetwork: string } }>("/api/config");
  return c.chain.didNetwork;
}

export const makeDid = (network: string, address: string) => `did:ethr:${network}:${address}`;

/** Must match the backend's linkMessage() exactly. */
export const linkMessage = (did: string, enrollmentNumber: string, otp: string) =>
  `University DID link\nDID: ${did}\nEnrollment: ${enrollmentNumber}\nCode: ${otp}`;

/** Same hash the backend anchors on-chain: keccak256 of the issuer-signed JWT (the part before any "~"). */
export const hashJwt = (token: string) => keccak256(toUtf8Bytes(token.split("~")[0]));

export const DID_REGEX = /^did:ethr:(?:[a-z0-9_]+(?::[a-z0-9_]+)?:)?0x[0-9a-fA-F]{40}$/;
export const addressFromDid = (did: string) => did.split(":").pop() as string;

/* ---- read-only chain info (via the backend) ---- */

export interface OwnerInfo {
  owner: string;
  nonce: string;
  registry: string;
}
export const fetchOwnerInfo = (address: string) => api<OwnerInfo>(`/api/did/${address}/owner`);
export const fetchCredentialStatus = (hash: string) => api<{ anchored: boolean; revoked: boolean }>(`/api/chain/status/${hash}`);

/* ---- gasless key rotation ---- */

/** Must equal the hash EthereumDIDRegistry.changeOwnerSigned() verifies (and backend rotationDigest()). */
export function rotationDigest(registry: string, nonce: bigint, identity: string, newOwner: string): string {
  return keccak256(solidityPacked(["bytes1", "bytes1", "address", "uint256", "address", "string", "address"], ["0x19", "0x00", registry, nonce, identity, "changeOwner", newOwner]));
}

/** Signs "move this DID to newOwner" with the CURRENT key. The key never leaves the browser; only the signature is sent. */
export function signRotation(currentPrivateKey: string, info: OwnerInfo, identity: string, newOwner: string) {
  const sig = new SigningKey(currentPrivateKey).sign(rotationDigest(info.registry, BigInt(info.nonce), identity, newOwner));
  return { v: sig.v, r: sig.r, s: sig.s };
}
