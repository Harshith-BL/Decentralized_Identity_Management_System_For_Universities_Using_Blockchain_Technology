import { API_URL, Alert, Button, CREDENTIAL_LABELS, Field, Input, Modal, QRCodeBox, Select, WALLET_URL, fmtDate } from "@did/ui";
import { FormEvent, useState } from "react";
import { useAuth } from "../auth";
import type { Student } from "./Students";

interface IssueResult {
  credential: { id: string; type: string; credentialHash: string };
  offer: { offerId: string; expiresAt: string; offerUri: string };
}

export default function IssueModal({ student, onClose }: { student: Student; onClose: () => void }) {
  const { call } = useAuth();
  const [type, setType] = useState("DEGREE");
  const [semester, setSemester] = useState("1");
  const [sgpa, setSgpa] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<IssueResult | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { studentId: student.id, type };
      if (type === "MARKSHEET") {
        body.semester = Number(semester);
        body.sgpa = Number(sgpa);
      }
      setResult(await call<IssueResult>("/api/admin/credentials", { method: "POST", body }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    const params = `id=${encodeURIComponent(result.offer.offerId)}&api=${encodeURIComponent(API_URL)}`;
    const qrValue = `university-did://offer?${params}`;
    const webLink = `${WALLET_URL}/#/offer?${params}`;
    return (
      <Modal title="Credential issued" onClose={onClose}>
        <div className="space-y-4 text-sm">
          <Alert tone="success">
            {CREDENTIAL_LABELS[result.credential.type]} issued to {student.fullName} and anchored on-chain.
          </Alert>
          <div className="flex flex-col items-center gap-2">
            <QRCodeBox value={qrValue} />
            <p className="text-center text-xs text-slate-500">Student scans this in their wallet. It works once and expires {fmtDate(result.offer.expiresAt)}.</p>
          </div>
          <Field label="Or send this link">
            <Input readOnly value={webLink} onFocus={(e) => e.target.select()} />
          </Field>
          <p className="text-xs text-slate-500">
            The university does not keep the credential after the wallet downloads it. If the offer expires unclaimed, issue it again.
          </p>
          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Issue credential to ${student.fullName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Credential type">
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            {Object.entries(CREDENTIAL_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        {type === "MARKSHEET" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Semester">
              <Input type="number" min={1} max={12} value={semester} onChange={(e) => setSemester(e.target.value)} required />
            </Field>
            <Field label="SGPA (0–10)">
              <Input type="number" step="0.01" min={0} max={10} value={sgpa} onChange={(e) => setSgpa(e.target.value)} required />
            </Field>
          </div>
        )}
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          Student details (name, enrollment no., program, CGPA) are filled in from the university record. The credential is signed with the university key, and only its hash goes on-chain.
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Issue and anchor
          </Button>
        </div>
      </form>
    </Modal>
  );
}
