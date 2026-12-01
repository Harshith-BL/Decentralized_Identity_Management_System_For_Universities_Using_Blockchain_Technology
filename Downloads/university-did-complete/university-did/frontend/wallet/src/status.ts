import { useEffect } from "react";
import { TYPE_LABELS } from "./jwt";
import { fetchCredentialStatus } from "./identity";
import { newEvent, useVault } from "./vault";

/**
 * Checks (once per unlock/credential change) whether the university has revoked any credential,
 * and records a "revoked" event on the timeline the first time it notices.
 * The check reads public chain data via the backend; it tells nobody where the credential is used.
 */
export function useRevocationCheck() {
  const { data, update } = useVault();
  const key = data?.credentials.map((c) => `${c.id}:${c.revokedAt ? 1 : 0}`).join("|") ?? "";

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    (async () => {
      for (const c of data.credentials) {
        if (c.revokedAt || cancelled) continue;
        try {
          const s = await fetchCredentialStatus(c.hash);
          if (s.revoked && !cancelled) {
            await update((d) => ({
              ...d,
              credentials: d.credentials.map((x) => (x.id === c.id ? { ...x, revokedAt: new Date().toISOString() } : x)),
              timeline: [newEvent("revoked", `${TYPE_LABELS[c.type] ?? c.type} was revoked by the university`, { credentialId: c.id }), ...d.timeline],
            }));
          }
        } catch {
          /* offline or chain unavailable: try again next time */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
