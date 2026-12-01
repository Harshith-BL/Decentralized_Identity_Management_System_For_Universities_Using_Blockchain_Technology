import { API_URL, Alert, Button, Card, PageHeader, api } from "@did/ui";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toStoredCredential, TYPE_LABELS } from "../jwt";
import { newEvent, useVault } from "../vault";

/** Receives a credential from a QR code / link. The user must press the button: nothing is claimed automatically. */
export default function Offer() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { data, update } = useVault();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const id = sp.get("id");
  const server = sp.get("api");
  if (!data) return null;

  if (!id || !server) return <Alert tone="error">This offer link is incomplete.</Alert>;

  // Only accept offers from the university server this wallet is configured for (anti-phishing).
  const trusted = server.replace(/\/$/, "") === API_URL.replace(/\/$/, "");
  if (!trusted)
    return (
      <>
        <PageHeader title="Credential offer" />
        <Alert tone="error">
          This offer points to an unknown server ({server}). This wallet only accepts credentials from {API_URL}. Do not continue.
        </Alert>
      </>
    );

  async function claim() {
    if (!data || !id) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ credential: string }>(`/api/offers/${encodeURIComponent(id)}/claim`, { method: "POST" });
      const stored = toStoredCredential(r.credential, data.did);
      if (data.credentials.some((c) => c.id === stored.id)) throw new Error("This credential is already in your wallet.");
      await update((d) => ({
        ...d,
        credentials: [stored, ...d.credentials],
        timeline: [newEvent("issued", `Received ${TYPE_LABELS[stored.type] ?? stored.type}`, { detail: `Issuer ${stored.issuer}`, credentialId: stored.id }), ...d.timeline],
      }));
      nav(`/credential/${encodeURIComponent(stored.id)}`, { replace: true });
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Credential offer" description="Your university wants to send you a credential." />
      <Card className="max-w-lg">
        <div className="space-y-3 text-sm">
          <div>
            Source: <span className="font-mono text-xs">{server}</span>
          </div>
          <p className="text-slate-600">
            It will be added to this wallet and encrypted on your device. The offer works only once, so the university does not keep a copy.
          </p>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex gap-2">
            <Button onClick={claim} loading={busy}>
              Add to wallet
            </Button>
            <Button variant="secondary" onClick={() => nav("/")}>
              Cancel
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
