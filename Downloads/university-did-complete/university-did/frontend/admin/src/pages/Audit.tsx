import { Alert, Badge, Empty, Loading, PageHeader, Table, Td, fmtDate } from "@did/ui";
import { useEffect, useState } from "react";
import { useAuth } from "../auth";

interface Log {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

const tone = (a: string) => (a.includes("REVOKED") ? "red" : a.includes("ISSUED") ? "green" : a.includes("RELINKED") || a.includes("ROTATED") ? "amber" : "indigo");

export default function Audit() {
  const { call } = useAuth();
  const [logs, setLogs] = useState<Log[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    call<{ logs: Log[] }>("/api/admin/audit")
      .then((r) => setLogs(r.logs))
      .catch((e) => setError(e.message));
  }, [call]);

  return (
    <>
      <PageHeader title="Audit log" description="Every issuance, revocation, student record and DID link, newest first (last 200)." />
      {error && <Alert tone="error">{error}</Alert>}
      {!logs && !error && <Loading />}
      {logs && logs.length === 0 && <Empty>Nothing logged yet.</Empty>}
      {logs && logs.length > 0 && (
        <Table head={["When", "Actor", "Action", "Details"]}>
          {logs.map((l) => (
            <tr key={l.id}>
              <Td className="whitespace-nowrap text-xs">{fmtDate(l.createdAt)}</Td>
              <Td className="text-xs">{l.actorEmail}</Td>
              <Td>
                <Badge tone={tone(l.action)}>{l.action}</Badge>
              </Td>
              <Td className="max-w-md break-all font-mono text-xs text-slate-500">{l.details ? JSON.stringify(l.details) : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
