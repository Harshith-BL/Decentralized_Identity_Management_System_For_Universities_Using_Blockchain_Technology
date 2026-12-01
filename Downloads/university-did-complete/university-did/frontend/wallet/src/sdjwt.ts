// SD-JWT (selective disclosure JWT), implemented directly from the IETF SD-JWT format.
//
//   issuer-signed JWT  ~ disclosure 1 ~ disclosure 2 ~ ...  ~
//
// Every selectively-disclosable claim is NOT in the JWT payload. The payload only holds a
// salted SHA-256 digest of it (in `_sd`). The holder keeps the disclosures (salt, name, value)
// and chooses which ones to hand to a verifier. A verifier recomputes each digest and checks it
// is listed in the signed payload, so nothing can be added or altered.
//
// IMPORTANT: this file is shared by the backend and the wallet. The wallet keeps an identical copy
// (frontend/wallet/src/sdjwt.ts); a test fails if the two drift apart. Use only isomorphic APIs.

import { decodeBase64, encodeBase64, getBytes, randomBytes, sha256, toUtf8Bytes, toUtf8String } from "ethers";

const toB64Url = (bytes: Uint8Array) => encodeBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function b64urlEncodeString(s: string): string {
  return toB64Url(toUtf8Bytes(s));
}

export function b64urlDecodeString(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return toUtf8String(decodeBase64(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
}

/** base64url(SHA-256(disclosure)), the value listed in `_sd`. */
export const digestOf = (disclosure: string) => toB64Url(getBytes(sha256(toUtf8Bytes(disclosure))));

export interface SdParts {
  visible: Record<string, unknown>; // claims left in the clear
  sd: string[]; // digests for the payload's `_sd` array (includes decoys)
  disclosures: string[]; // kept by the holder
}

/** Splits claims into always-visible ones and salted, hashed, selectively-disclosable ones. */
export function createDisclosures(claims: Record<string, unknown>, selective: string[], decoys = 2): SdParts {
  const visible: Record<string, unknown> = {};
  const disclosures: string[] = [];
  const sd: string[] = [];
  for (const [name, value] of Object.entries(claims)) {
    if (value === undefined) continue;
    if (!selective.includes(name)) {
      visible[name] = value;
      continue;
    }
    const salt = toB64Url(randomBytes(16));
    const d = b64urlEncodeString(JSON.stringify([salt, name, value]));
    disclosures.push(d);
    sd.push(digestOf(d));
  }
  // Decoy digests hide how many claims the credential really has.
  for (let i = 0; i < decoys; i++) sd.push(digestOf(toB64Url(randomBytes(16))));
  return { visible, sd: sd.sort(), disclosures };
}

export const serializeSdJwt = (issuerJwt: string, disclosures: string[]) => `${issuerJwt}~${disclosures.join("~")}${disclosures.length ? "~" : ""}`;

export const isSdJwt = (token: string) => token.includes("~");

/** Splits `jwt~d1~d2~`. Key-binding JWTs are not used here (the holder signs the surrounding presentation instead). */
export function splitSdJwt(token: string): { jwt: string; disclosures: string[] } {
  if (!token.endsWith("~")) throw new Error("Unsupported SD-JWT format (expected a trailing '~')");
  const parts = token.split("~");
  return { jwt: parts[0], disclosures: parts.slice(1).filter((p) => p.length > 0) };
}

export function decodeDisclosure(d: string): { salt: string; name: string; value: unknown } {
  const arr = JSON.parse(b64urlDecodeString(d));
  if (!Array.isArray(arr) || arr.length !== 3 || typeof arr[1] !== "string") throw new Error("Malformed disclosure");
  return { salt: arr[0], name: arr[1], value: arr[2] };
}

/**
 * Checks every disclosure against the signed payload and returns the claims the holder revealed.
 * Throws if any disclosure is not listed in `_sd`, is repeated, or collides with a visible claim.
 */
export function resolveClaims(payload: Record<string, any>, disclosures: string[]): { claims: Record<string, unknown> } {
  if (payload._sd_alg !== "sha-256") throw new Error("Unsupported _sd_alg");
  const listed = new Set<string>(Array.isArray(payload._sd) ? payload._sd : []);
  const { _sd, _sd_alg, ...visible } = payload;
  void _sd;
  void _sd_alg;
  const claims: Record<string, unknown> = { ...visible };
  const seen = new Set<string>();
  for (const d of disclosures) {
    const digest = digestOf(d);
    if (!listed.has(digest)) throw new Error("A disclosure does not belong to this credential");
    if (seen.has(digest)) throw new Error("Duplicate disclosure");
    seen.add(digest);
    const { name, value } = decodeDisclosure(d);
    if (name in claims) throw new Error(`Claim "${name}" is defined twice`);
    claims[name] = value;
  }
  return { claims };
}

/** Holder side: keep only the disclosures for the claims in `reveal`. */
export function presentSdJwt(full: string, reveal: string[]): string {
  const { jwt, disclosures } = splitSdJwt(full);
  const keep = disclosures.filter((d) => reveal.includes(decodeDisclosure(d).name));
  return serializeSdJwt(jwt, keep);
}

/** Names of the claims the holder could still disclose from this credential. */
export function disclosableNames(full: string): string[] {
  return splitSdJwt(full).disclosures.map((d) => decodeDisclosure(d).name);
}
