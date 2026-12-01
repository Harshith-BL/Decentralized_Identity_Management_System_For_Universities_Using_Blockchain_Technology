import crypto from "crypto";
import type { VerificationResult } from "./verify";

/**
 * Presentation requests created by a verifier (employer).
 * Held in memory only: the verifier side keeps no university data and nothing here touches the university database.
 * Trade-off: requests are lost on restart (they only live a few minutes anyway).
 */
export interface PresentationRequest {
  id: string;
  nonce: string; // random, single-use: stops replay of a captured presentation
  audience: string; // the wallet must sign this into the presentation (binds it to this request)
  verifierName: string;
  purpose: string;
  credentialType: string; // a credential type name, or "ANY"
  requestedClaims: string[]; // claims the verifier needs disclosed (empty = no specific claims)
  createdAt: number;
  expiresAt: number;
  pollToken: string; // secret only the creating verifier knows; needed to read the result
  used: boolean;
  status: "pending" | "completed";
  result?: VerificationResult;
}

const store = new Map<string, PresentationRequest>();
const KEEP_MS = 60 * 60 * 1000;

export function createRequest(p: { verifierName: string; purpose: string; credentialType: string; requestedClaims?: string[]; ttlMinutes: number }): PresentationRequest {
  purge();
  const id = crypto.randomBytes(16).toString("base64url");
  const now = Date.now();
  const r: PresentationRequest = {
    id,
    nonce: crypto.randomBytes(16).toString("hex"),
    audience: `urn:presentation-request:${id}`,
    verifierName: p.verifierName,
    purpose: p.purpose,
    credentialType: p.credentialType,
    requestedClaims: p.requestedClaims ?? [],
    createdAt: now,
    expiresAt: now + p.ttlMinutes * 60_000,
    pollToken: crypto.randomBytes(24).toString("base64url"),
    used: false,
    status: "pending",
  };
  store.set(id, r);
  return r;
}

export const getRequest = (id: string) => store.get(id);

/** What the wallet is allowed to see (never the pollToken or the result). */
export function publicView(r: PresentationRequest) {
  return {
    id: r.id,
    nonce: r.nonce,
    audience: r.audience,
    verifierName: r.verifierName,
    purpose: r.purpose,
    credentialType: r.credentialType,
    requestedClaims: r.requestedClaims,
    createdAt: new Date(r.createdAt).toISOString(),
    expiresAt: new Date(r.expiresAt).toISOString(),
  };
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function purge() {
  const now = Date.now();
  for (const [k, v] of store) if (v.expiresAt + KEEP_MS < now) store.delete(k);
}
