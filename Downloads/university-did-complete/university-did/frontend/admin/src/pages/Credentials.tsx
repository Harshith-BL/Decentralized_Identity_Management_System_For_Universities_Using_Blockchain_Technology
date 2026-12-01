import { Alert, Badge, Button, CREDENTIAL_LABELS, Empty, Field, Input, Loading, Modal, PageHeader, Table, Td, fmtDate, shortHash } from "@did/ui";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth";

interface Cred {
  id: string;
  type: string;
  credentialHash: string;
  issuedAt: string;
  expiresAt: string | null;
  revoked: boolean;
  revokedAt: string | null;
  revokeReason: string | null;
  student: { fullName: string; enrollmentNumber: string };
}

export default function Credentials() {
  const { call } = useAuth();
  const [rows, setRows] = useState<Cred[] | null>(null);
  const [error, setError] = useState("");
  const [revoking, setRevoking] = useState<Cred | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await call<{ credentials: Cred[] }>("/api/admin/credentials")).credentials);
    } catch (e: any) {
      setError(e.message);
    }
  }, [call]);

  useEffect(() => {
    load();
  }, [load]);

  const status = (c: Cred) => {
    if (c.revoked) return <Badge tone="red">Revoked</Badge>;
    if (c.expiresAt && new Date(c.expiresAt) < new Date()) return <Badge tone="amber">Expired</Badge>;
    return <Badge tone="green">Active</Badge>;
  };

  return (
    <>
      <PageHeader title="Issued credentials" description="Only the hash and metadata are stored. Revoking marks the hash as revoked on-chain, so every verifier sees it instantly." />
      {error && <Alert tone="error">{error}</Alert>}
      {!rows && !error && <Loading />}
      {rows && rows.length === 0 && <Empty>No credentials issued yet. Go to Students and issue one.</Empty>}
      {rows && rows.length > 0 && (
        <Table head={["Student", "Type", "Hash", "Issued", "Expires", "Status", ""]}>
          {rows.map((c) => (
            <tr key={c.id}>
              <Td>
                <div className="font-medium">{c.student.fullName}</div>
                <div className="font-mono text-xs text-slate-500">{c.student.enrollmentNumber}</div>
              </Td>
              <Td>{CREDENTIAL_LABELS[c.type] ?? c.type}</Td>
              <Td className="font-mono text-xs">
                <span title={c.credentialHash}>{shortHash(c.credentialHash)}</span>
              </Td>
              <Td className="text-xs">{fmtDate(c.issuedAt)}</Td>
              <Td className="text-xs">{c.expiresAt ? fmtDate(c.expiresAt) : "Never"}</Td>
              <Td>
                {status(c)}
                {c.revoked && c.revokeReason && <div className="mt-1 max-w-[12rem] text-xs text-slate-500">{c.revokeReason}</div>}
              </Td>
              <Td className="text-right">
                {!c.revoked && (
                  <Button variant="danger" onClick={() => setRevoking(c)}>
                    Revoke
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {revoking && (
        <RevokeModal
          cred={revoking}
          onClose={() => setRevoking(null)}
          onDone={() => {
            setRevoking(null);
            load();
          }}
        />
      )}
    </>
  );
}

function RevokeModal({ cred, onClose, onDone }: { cred: Cred; onClose: () => void; onDone: () => void }) {
  const { call } = useAuth();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call(`/api/admin/credentials/${cred.id}/revoke`, { method: "POST", body: { reason } });
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Revoke credential" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Alert tone="warning">
          This revokes the {CREDENTIAL_LABELS[cred.type]} of {cred.student.fullName} on-chain. It cannot be undone; you would need to issue a new credential.
        </Alert>
        <Field label="Reason (recorded in the audit log)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Error in degree classification" required minLength={3} autoFocus />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Revoke
          </Button>
        </div>
      </form>
    </Modal>
  );
}
