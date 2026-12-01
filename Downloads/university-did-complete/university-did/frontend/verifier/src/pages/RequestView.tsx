import { API_URL, Alert, Badge, Button, Card, Checklist, Input, Loading, PageHeader, PresentationRequestView, QRCodeBox, VC_TYPE_LABELS, VerificationResult, WALLET_URL, api, claimLabel, claimValueText, fmtDate, shortHash } from "@did/ui";
import { downloadReportPdf } from "../report";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

interface Poll {
  status: "pending" | "completed" | "expired";
  request: PresentationRequestView;
  result: VerificationResult | null;
}

export default function RequestView() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const token = sp.get("t") ?? "";
  const nav = useNavigate();
  const [poll, setPoll] = useState<Poll | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!id) return;
    let stop = false;
    let timer: number;
    async function tick() {
      try {
        const p = await api<Poll>(`/api/verifier/requests/${encodeURIComponent(id!)}/result`, { headers: { "X-Poll-Token": token } });
        if (stop) return;
        setPoll(p);
        setError("");
        if (p.status === "pending") timer = window.setTimeout(tick, 2000);
      } catch (e: any) {
        if (stop) return;
        setError(e.message);
        if (!/403|404|Invalid|not found/i.test(e.message)) timer = window.setTimeout(tick, 4000);
      }
    }
    tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [id, token]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (error && !poll) return <Alert tone="error">{error}</Alert>;
  if (!poll) return <Loading />;

  const { request: r, status, result } = poll;
  const params = `id=${encodeURIComponent(r.id)}&api=${encodeURIComponent(API_URL)}`;
  const qrValue = `university-did://present?${params}`;
  const link = `${WALLET_URL}/#/present?${params}`;
  const msLeft = new Date(r.expiresAt).getTime() - now;
  const typeLabel = r.credentialType === "ANY" ? "Any credential" : VC_TYPE_LABELS[r.credentialType] ?? r.credentialType;

  if (status === "completed" && result) return <Report result={result} request={r} onAgain={() => nav("/")} />;

  if (status === "expired" || msLeft <= 0)
    return (
      <>
        <PageHeader title="Request expired" />
        <Alert tone="warning">Nobody responded in time. Create a new request to try again.</Alert>
        <div className="mt-4">
          <Button onClick={() => nav("/")}>New request</Button>
        </div>
      </>
    );

  const mm = Math.floor(msLeft / 60000);
  const ss = Math.floor((msLeft % 60000) / 1000).toString().padStart(2, "0");

  return (
    <>
      <PageHeader title="Waiting for the candidate" description={`${typeLabel} · ${r.purpose}`} />
      {r.requestedClaims.length > 0 && (
        <div className="mb-3 max-w-xl text-sm text-slate-600">
          Asking the candidate to reveal only: {r.requestedClaims.map((c) => claimLabel(c)).join(" · ")}
        </div>
      )}
      <Card className="max-w-xl">
        <div className="flex flex-col items-center gap-3">
          <QRCodeBox value={qrValue} size={240} />
          <p className="text-center text-sm text-slate-600">Ask the candidate to open their wallet, choose Scan QR, and approve the request.</p>
          <div className="flex items-center gap-2 text-sm">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-500" />
            Waiting… expires in {mm}:{ss}
          </div>
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs text-slate-500">Or send this link</label>
          <Input readOnly value={link} onFocus={(e) => e.target.select()} />
        </div>
        <div className="mt-4 flex justify-between text-xs text-slate-400">
          <span>Nonce {r.nonce.slice(0, 8)}…</span>
          <Button variant="ghost" onClick={() => nav("/")}>
            Cancel
          </Button>
        </div>
      </Card>
    </>
  );
}

function Report({ result, request, onAgain }: { result: VerificationResult; request: PresentationRequestView; onAgain: () => void }) {
  const c = result.credential;
  return (
    <>
      <PageHeader title="Verification report" description={`${request.verifierName} · ${request.purpose}`} />
      <div className="max-w-3xl space-y-4">
        <div className={`rounded-xl border-2 p-5 ${result.passed ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}>
          <div className="flex items-center gap-3">
            <span className={`text-3xl ${result.passed ? "text-green-600" : "text-red-600"}`}>{result.passed ? "✓" : "✗"}</span>
            <div>
              <div className={`text-xl font-semibold ${result.passed ? "text-green-800" : "text-red-800"}`}>{result.passed ? "VERIFIED" : "VERIFICATION FAILED"}</div>
              {!result.passed && <div className="text-sm text-red-700">Reason: {result.reason}</div>}
              <div className="text-xs text-slate-500">Checked {fmtDate(result.verifiedAt)}</div>
            </div>
          </div>
        </div>

        <div>
          <h2 className="mb-2 font-medium">Checks</h2>
          <Checklist checks={result.checks} />
        </div>

        {c && (
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-medium">{VC_TYPE_LABELS[c.type] ?? c.type}</h2>
              <Badge tone={result.passed ? "green" : "red"}>{result.passed ? "Valid" : "Do not rely on this"}</Badge>
            </div>
            <div className="mb-2 text-xs uppercase tracking-wide text-slate-500">Information disclosed by the holder</div>
            {Object.keys(c.subject).filter((k) => k !== "id").length === 0 ? (
              <p className="text-sm text-slate-500">No personal details were disclosed.</p>
            ) : (
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {Object.entries(c.subject)
                  .filter(([k]) => k !== "id")
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-slate-500">{claimLabel(k)}</dt>
                      <dd className="break-words text-sm font-medium">{claimValueText(k, v)}</dd>
                    </div>
                  ))}
              </dl>
            )}
            <p className="mt-2 text-xs text-slate-500">Everything else in the credential stayed private with the holder.</p>
            <hr className="my-3" />
            <dl className="space-y-1 text-xs text-slate-500">
              <div>
                Issuer: <span className="break-all font-mono">{c.issuer}</span>
              </div>
              <div>
                Holder: <span className="break-all font-mono">{c.holder}</span>
              </div>
              <div>
                Credential hash: <span className="font-mono" title={c.hash}>{shortHash(c.hash)}</span>
              </div>
              <div>Issued: {fmtDate(c.issuedAt)} · Expires: {c.expiresAt ? fmtDate(c.expiresAt) : "never"}</div>
            </dl>
          </Card>
        )}

        <div className="flex gap-2">
          <Button onClick={() => downloadReportPdf(result, request)}>Download PDF report</Button>
          <Button variant="secondary" onClick={onAgain}>
            New verification
          </Button>
        </div>
      </div>
    </>
  );
}
