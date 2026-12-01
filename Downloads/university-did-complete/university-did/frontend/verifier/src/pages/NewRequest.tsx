import { Alert, Button, CLAIMS_BY_TYPE, Card, Field, Input, PageHeader, PresentationRequestView, Select, VC_TYPE_LABELS, api, claimLabel } from "@did/ui";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";

export default function NewRequest() {
  const nav = useNavigate();
  const [verifierName, setVerifierName] = useState("Acme Corp HR");
  const [purpose, setPurpose] = useState("Employment verification");
  const [credentialType, setCredentialType] = useState("UniversityDegreeCredential");
  const [ttl, setTtl] = useState("5");
  const [claims, setClaims] = useState<string[]>(["degreeCompleted", "cgpa_gte_7_5"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ request: PresentationRequestView; pollToken: string }>("/api/verifier/requests", {
        method: "POST",
        body: { verifierName, purpose, credentialType, requestedClaims: credentialType === "ANY" ? [] : claims, ttlMinutes: Number(ttl) },
      });
      nav(`/request/${r.request.id}?t=${encodeURIComponent(r.pollToken)}`);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Verify a credential" description="Create a request. The candidate scans the QR code with their wallet and chooses whether to share." />
      <Card className="max-w-xl">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Your organisation">
            <Input value={verifierName} onChange={(e) => setVerifierName(e.target.value)} required minLength={2} />
          </Field>
          <Field label="Purpose" hint="The candidate sees this before approving.">
            <Input value={purpose} onChange={(e) => setPurpose(e.target.value)} required minLength={3} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Credential needed">
              <Select
                value={credentialType}
                onChange={(e) => {
                  setCredentialType(e.target.value);
                  setClaims(e.target.value === "UniversityDegreeCredential" ? ["degreeCompleted", "cgpa_gte_7_5"] : []);
                }}
              >
                <option value="ANY">Any credential</option>
                {Object.entries(VC_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Request valid for">
              <Select value={ttl} onChange={(e) => setTtl(e.target.value)}>
                {[2, 5, 10, 15].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {credentialType !== "ANY" && (
            <Field label="What do you need to know?" hint="Ask only for what you need. The candidate reveals just these, and everything else stays private.">
              <div className="grid gap-1.5 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                {(CLAIMS_BY_TYPE[credentialType] ?? []).map((c) => (
                  <label key={c} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={claims.includes(c)} onChange={(e) => setClaims(e.target.checked ? [...claims, c] : claims.filter((x) => x !== c))} />
                    {claimLabel(c)}
                  </label>
                ))}
              </div>
            </Field>
          )}
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            Each request carries a random single-use nonce and an expiry, so a captured response cannot be replayed.
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" loading={busy}>
            Create request and show QR
          </Button>
        </form>
      </Card>
    </>
  );
}
