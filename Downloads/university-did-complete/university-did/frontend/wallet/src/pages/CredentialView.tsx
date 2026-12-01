import { Alert, Badge, Button, Card, PageHeader, claimLabel, claimValueText, fmtDate, isProofClaim, shortHash } from "@did/ui";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { TYPE_LABELS } from "../jwt";
import { useRevocationCheck } from "../status";
import { useVault } from "../vault";

export default function CredentialView() {
  const { id } = useParams();
  const { data, update } = useVault();
  const nav = useNavigate();
  useRevocationCheck();
  const [showRaw, setShowRaw] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const c = data?.credentials.find((x) => x.id === id);
  if (!data) return null;
  if (!c) return <Alert tone="error">Credential not found.</Alert>;

  const expired = c.expiresAt && new Date(c.expiresAt) < new Date();
  const entries = Object.entries(c.subject).filter(([k]) => k !== "id");
  const fields = entries.filter(([k]) => !isProofClaim(k));
  const proofs = entries.filter(([k]) => isProofClaim(k));

  return (
    <>
      <PageHeader
        title={TYPE_LABELS[c.type] ?? c.type}
        description={`Issued ${fmtDate(c.issuedAt)}`}
        action={c.revokedAt ? <Badge tone="red">Revoked</Badge> : expired ? <Badge tone="amber">Expired</Badge> : <Badge tone="green">Valid</Badge>}
      />
      {c.revokedAt && (
        <div className="mb-4">
          <Alert tone="error">The university revoked this credential on {fmtDate(c.revokedAt)}. Verifiers will reject it.</Alert>
        </div>
      )}
      <Card>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {fields.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs uppercase tracking-wide text-slate-500">{claimLabel(k)}</dt>
              <dd className="mt-0.5 break-words text-sm">
                {typeof v === "object" ? <span className="font-mono text-xs">{JSON.stringify(v)}</span> : claimValueText(k, v)}
              </dd>
            </div>
          ))}
        </dl>
        {proofs.length > 0 && (
          <>
            <hr className="my-4" />
            <div className="mb-2 text-xs uppercase tracking-wide text-slate-500">Statements you can prove without revealing the exact numbers</div>
            <div className="flex flex-wrap gap-2">
              {proofs.map(([k, v]) => (
                <Badge key={k} tone={v === true ? "green" : "slate"}>
                  {claimLabel(k)}: {claimValueText(k, v)}
                </Badge>
              ))}
            </div>
          </>
        )}
        <hr className="my-4" />
        <dl className="space-y-2 text-xs text-slate-500">
          <div>
            Issuer: <span className="break-all font-mono">{c.issuer}</span>
          </div>
          <div>
            Expires: {c.expiresAt ? fmtDate(c.expiresAt) : "never"}
          </div>
          <div>
            Credential hash (anchored on-chain): <span className="font-mono" title={c.hash}>{shortHash(c.hash)}</span>
          </div>
        </dl>
      </Card>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setShowRaw(!showRaw)}>
          {showRaw ? "Hide" : "Show"} raw credential
        </Button>
        <Button variant="secondary" onClick={() => nav("/")}>
          Back
        </Button>
        {!confirmDelete ? (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            Delete from wallet
          </Button>
        ) : (
          <Button
            variant="danger"
            onClick={async () => {
              await update((d) => ({ ...d, credentials: d.credentials.filter((x) => x.id !== c.id) }));
              nav("/");
            }}
          >
            Confirm delete (cannot be undone)
          </Button>
        )}
      </div>
      {showRaw && <pre className="mt-3 max-h-64 overflow-auto break-all whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{c.jwt}</pre>}
    </>
  );
}
