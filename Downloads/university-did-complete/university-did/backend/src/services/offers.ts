import crypto from "crypto";

interface Offer {
  jwt: string;
  credentialId: string;
  expiresAt: number;
}

/**
 * Short-lived, one-time credential offers held IN MEMORY only.
 * The credential is deleted the moment the wallet claims it (or when it expires),
 * so the university never keeps the credential after delivery.
 * Trade-off: offers are lost if the backend restarts (admin can simply re-issue).
 */
const offers = new Map<string, Offer>();
const TTL_MS = 15 * 60 * 1000;

export function createOffer(jwt: string, credentialId: string): { offerId: string; expiresAt: Date } {
  purgeExpired();
  const offerId = crypto.randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + TTL_MS;
  offers.set(offerId, { jwt, credentialId, expiresAt });
  return { offerId, expiresAt: new Date(expiresAt) };
}

/** Returns the credential once, then forgets it. */
export function claimOffer(offerId: string): { jwt: string; credentialId: string } | null {
  purgeExpired();
  const o = offers.get(offerId);
  if (!o) return null;
  offers.delete(offerId);
  return { jwt: o.jwt, credentialId: o.credentialId };
}

export function pendingOffers(): number {
  purgeExpired();
  return offers.size;
}

function purgeExpired() {
  const now = Date.now();
  for (const [k, v] of offers) if (v.expiresAt <= now) offers.delete(k);
}
