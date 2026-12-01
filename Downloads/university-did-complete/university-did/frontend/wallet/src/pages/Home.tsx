import { Alert, Badge, Button, CREDENTIAL_LABELS, Card, Empty, PageHeader, fmtDay } from "@did/ui";
import { Link as RLink, useNavigate } from "react-router-dom";
import { TYPE_LABELS } from "../jwt";
import { useRevocationCheck } from "../status";
import { useVault } from "../vault";

export default function Home() {
  const { data } = useVault();
  const nav = useNavigate();
  useRevocationCheck();
  if (!data) return null;

  return (
    <>
      <PageHeader title="My credentials" description="Stored encrypted on this device. The university never sees where you use them." action={<Button onClick={() => nav("/scan")}>Scan QR</Button>} />

      {!data.linked && (
        <div className="mb-4">
          <Alert tone="warning">
            Your wallet is not linked to your university record yet, so the university cannot issue credentials to you.{" "}
            <RLink to="/link" className="font-medium underline">
              Link now
            </RLink>
          </Alert>
        </div>
      )}

      {data.credentials.length === 0 ? (
        <Empty>
          No credentials yet. {data.linked ? "Ask the university to issue one, then scan the QR code it gives you." : "Link your wallet first, then scan the QR code the university gives you."}
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.credentials.map((c) => {
            const expired = c.expiresAt && new Date(c.expiresAt) < new Date();
            const revoked = !!c.revokedAt;
            const label = TYPE_LABELS[c.type] ?? CREDENTIAL_LABELS[c.type] ?? c.type;
            return (
              <RLink key={c.id} to={`/credential/${encodeURIComponent(c.id)}`}>
                <Card className="h-full transition hover:border-indigo-300 hover:shadow">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold">{label}</div>
                    {revoked ? <Badge tone="red">Revoked</Badge> : expired ? <Badge tone="amber">Expired</Badge> : <Badge tone="green">Valid</Badge>}
                  </div>
                  <div className="mt-2 text-sm text-slate-600">{String(c.subject.fullName ?? "")}</div>
                  <div className="mt-3 text-xs text-slate-500">
                    Issued {fmtDay(c.issuedAt)} · {c.expiresAt ? `expires ${fmtDay(c.expiresAt)}` : "no expiry"}
                  </div>
                </Card>
              </RLink>
            );
          })}
        </div>
      )}
    </>
  );
}
