import { API_URL, Alert, Badge, Button, Card, Checklist, Loading, PageHeader, PresentationRequestView, VC_TYPE_LABELS, VerificationResult, api, claimLabel, claimValueText, fmtDate } from "@did/ui";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { walletFromMnemonic } from "../identity";
import { buildPresentation } from "../presentation";
import { disclosableNames, presentSdJwt } from "../sdjwt";
import { newEvent, useVault } from "../vault";

/** Flow C: the student sees exactly what will be shared (and what will stay private), then approves. */
export default function Present() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { data, update } = useVault();
  const id = sp.get("id");
  const server = sp.get("api");

  const [req, setReq] = useState<PresentationRequestView | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Pick<VerificationResult, "passed" | "reason" | "checks"> | null>(null);
  const [now, setNow] = useState(Date.now());

  const trusted = !!server && server.replace(/\/$/, "") === API_URL.replace(/\/$/, "");

  useEffect(() => {
    if (!id || !trusted) return;
    api<{ request: PresentationRequestView }>(`/api/verifier/requests/${encodeURIComponent(id)}`)
      .then((r) => setReq(r.request))
      .catch((e) => setError(e.message));
  }, [id, trusted]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!data) return null;
  if (!id || !server) return <Alert tone="error">This request link is incomplete.</Alert>;
  if (!trusted)
    return (
      <Alert tone="error">
        This request points to an unknown server ({server}). This wallet only talks to {API_URL}. Do not continue.
      </Alert>
    );
  if (error && !req) return <Alert tone="error">{error}</Alert>;
  if (!req) return <Loading text="Loading request…" />;

  const msLeft = new Date(req.expiresAt).getTime() - now;
  const expired = msLeft <= 0;
  const typeLabel = req.credentialType === "ANY" ? "Any credential" : VC_TYPE_LABELS[req.credentialType] ?? req.credentialType;

  const matching = data.credentials.filter((c) => req.credentialType === "ANY" || c.type === req.credentialType);
  const usable = matching.filter((c) => !c.revokedAt && (!c.expiresAt || new Date(c.expiresAt) > new Date()));
  const chosen = data.credentials.find((c) => c.id === (selected || usable[0]?.id));

  // What would be disclosed from the chosen credential?
  const isSd = chosen?.format === "sd_jwt";
  const available = chosen ? (isSd ? disclosableNames(chosen.jwt) : Object.keys(chosen.subject)) : [];
  const wanted = req.requestedClaims;
  const reveal = !chosen ? [] : isSd ? (wanted.length ? wanted.filter((c) => available.includes(c)) : available) : available;
  const cannotProvide = chosen ? wanted.filter((c) => !available.includes(c)) : [];
  const hidden = available.filter((c) => !reveal.includes(c));

  async function approve() {
    if (!chosen || !req) return;
    setBusy(true);
    setError("");
    try {
      const signer = walletFromMnemonic(data!.mnemonic);
      const token = isSd ? presentSdJwt(chosen.jwt, reveal) : chosen.jwt;
      const presentation = await buildPresentation({ privateKey: signer.privateKey, holderDid: data!.did, credentialToken: token, nonce: req.nonce, audience: req.audience });
      const r = await api<Pick<VerificationResult, "passed" | "reason" | "checks">>(`/api/verifier/requests/${encodeURIComponent(req.id)}/present`, { method: "POST", body: { presentation } });
      setResult(r);
      await update((d) => ({
        ...d,
        timeline: [
          newEvent("shared", `Shared ${VC_TYPE_LABELS[chosen.type] ?? chosen.type} with ${req.verifierName}`, {
            detail: `Purpose: ${req.purpose} · Shared: ${reveal.map(claimLabel).join(", ") || "nothing"} · Result: ${r.passed ? "verified" : `rejected (${r.reason})`}`,
            credentialId: chosen.id,
          }),
          ...d.timeline,
        ],
      }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (result)
    return (
      <>
        <PageHeader title="Presentation sent" description={`To ${req.verifierName}`} />
        <div className="max-w-2xl space-y-4">
          <Alert tone={result.passed ? "success" : "error"}>{result.passed ? "The verifier accepted your credential." : `The verifier rejected it: ${result.reason}`}</Alert>
          <Checklist checks={result.checks} />
          <Button onClick={() => nav("/")}>Done</Button>
        </div>
      </>
    );

  const mm = Math.max(0, Math.floor(msLeft / 60000));
  const ss = Math.max(0, Math.floor((msLeft % 60000) / 1000)).toString().padStart(2, "0");

  return (
    <>
      <PageHeader title="Share a credential?" description={`${req.verifierName} is asking you to prove something.`} />
      <div className="max-w-2xl space-y-4">
        <Card>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Requested by</dt>
              <dd className="font-medium">{req.verifierName}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Asking for</dt>
              <dd>{typeLabel}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wide text-slate-500">Purpose</dt>
              <dd>{req.purpose}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-500">Request expires</dt>
              <dd>{expired ? <Badge tone="red">Expired</Badge> : `${mm}:${ss} left`}</dd>
            </div>
          </dl>
        </Card>

        {matching.length === 0 && <Alert tone="warning">You have no credential of this type, so there is nothing to share.</Alert>}
        {matching.length > 0 && usable.length === 0 && <Alert tone="warning">Your matching credentials are expired or revoked, so they cannot be shared.</Alert>}

        {usable.length > 1 && (
          <Card>
            <div className="mb-2 text-sm font-medium">Choose which credential to share</div>
            <div className="space-y-2">
              {usable.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="radio" checked={chosen?.id === c.id} onChange={() => setSelected(c.id)} />
                  {VC_TYPE_LABELS[c.type] ?? c.type} · issued {fmtDate(c.issuedAt)}
                </label>
              ))}
            </div>
          </Card>
        )}

        {chosen && (
          <>
            <Card className="border-green-200">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Badge tone="green">Will be shared</Badge>
              </div>
              {reveal.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing from the credential itself.</p>
              ) : (
                <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {reveal.map((k) => (
                    <div key={k}>
                      <dt className="text-xs text-slate-500">{claimLabel(k)}</dt>
                      <dd className="break-words text-sm font-medium">{claimValueText(k, chosen.subject[k])}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="mt-3 text-xs text-slate-500">
                Also visible to the verifier: your DID <span className="break-all font-mono">{data.did}</span>, the credential type and who issued it.
              </p>
            </Card>

            {isSd && hidden.length > 0 && (
              <Card className="border-slate-200">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <Badge tone="slate">Stays private</Badge>
                </div>
                <p className="text-sm text-slate-600">{hidden.map(claimLabel).join(" · ")}</p>
                <p className="mt-2 text-xs text-slate-500">The verifier cannot see these, and cannot tell what they contain.</p>
              </Card>
            )}
            {!isSd && <Alert tone="info">This is an older credential format, so all of its fields are shared.</Alert>}
            {isSd && wanted.length === 0 && <Alert tone="info">The verifier did not ask for specific details, so everything in this credential will be shared.</Alert>}
            {cannotProvide.length > 0 && <Alert tone="error">This credential cannot provide: {cannotProvide.map(claimLabel).join(", ")}. Sharing it would be rejected.</Alert>}
            <p className="text-xs text-slate-500">The university is not contacted and never learns about this.</p>
          </>
        )}

        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex gap-2">
          <Button onClick={approve} loading={busy} disabled={!chosen || expired || cannotProvide.length > 0}>
            Approve and share
          </Button>
          <Button variant="secondary" onClick={() => nav("/")}>
            Decline
          </Button>
        </div>
      </div>
    </>
  );
}
