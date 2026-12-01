import { Alert, Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Table, Td, fmtDay, shortHash } from "@did/ui";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth";
import IssueModal from "./IssueModal";

export interface Student {
  id: string;
  enrollmentNumber: string;
  fullName: string;
  email: string;
  program: string;
  department: string;
  admissionYear: number;
  graduationYear: number | null;
  cgpa: number;
  did: string | null;
  didLinkedAt: string | null;
}

export default function Students() {
  const { call } = useAuth();
  const [students, setStudents] = useState<Student[] | null>(null);
  const [error, setError] = useState("");
  const [issueFor, setIssueFor] = useState<Student | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setStudents((await call<{ students: Student[] }>("/api/admin/students")).students);
    } catch (e: any) {
      setError(e.message);
    }
  }, [call]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <PageHeader
        title="Students"
        description="A student can receive credentials once they have linked their wallet DID (email OTP onboarding)."
        action={<Button onClick={() => setAdding(true)}>+ Add student</Button>}
      />
      {error && <Alert tone="error">{error}</Alert>}
      {!students && !error && <Loading />}
      {students && students.length === 0 && <Empty>No students yet.</Empty>}
      {students && students.length > 0 && (
        <Table head={["Enrollment", "Name", "Program", "CGPA", "Wallet DID", ""]}>
          {students.map((s) => (
            <tr key={s.id}>
              <Td className="font-mono text-xs">{s.enrollmentNumber}</Td>
              <Td>
                <div className="font-medium">{s.fullName}</div>
                <div className="text-xs text-slate-500">{s.email}</div>
              </Td>
              <Td>
                {s.program}
                <div className="text-xs text-slate-500">
                  {s.admissionYear} – {s.graduationYear ?? "ongoing"}
                </div>
              </Td>
              <Td>{s.cgpa.toFixed(2)}</Td>
              <Td>
                {s.did ? (
                  <div>
                    <Badge tone="green">Linked</Badge>
                    <div className="mt-1 font-mono text-xs text-slate-500" title={s.did}>
                      {shortHash(s.did)}
                    </div>
                    <div className="text-xs text-slate-400">{fmtDay(s.didLinkedAt)}</div>
                  </div>
                ) : (
                  <Badge tone="amber">Not onboarded</Badge>
                )}
              </Td>
              <Td className="text-right">
                <Button variant="secondary" disabled={!s.did} onClick={() => setIssueFor(s)} title={s.did ? "" : "Student must link a DID first"}>
                  Issue credential
                </Button>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      {issueFor && <IssueModal student={issueFor} onClose={() => setIssueFor(null)} />}
      {adding && (
        <AddStudentModal
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            load();
          }}
        />
      )}
    </>
  );
}

function AddStudentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { call } = useAuth();
  const [f, setF] = useState({ enrollmentNumber: "", fullName: "", email: "", program: "", department: "", admissionYear: "2022", graduationYear: "", cgpa: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call("/api/admin/students", {
        method: "POST",
        body: {
          enrollmentNumber: f.enrollmentNumber.trim(),
          fullName: f.fullName.trim(),
          email: f.email.trim(),
          program: f.program.trim(),
          department: f.department.trim(),
          admissionYear: Number(f.admissionYear),
          graduationYear: f.graduationYear ? Number(f.graduationYear) : null,
          cgpa: Number(f.cgpa),
        },
      });
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add student record" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Enrollment no.">
            <Input value={f.enrollmentNumber} onChange={set("enrollmentNumber")} required />
          </Field>
          <Field label="Full name">
            <Input value={f.fullName} onChange={set("fullName")} required />
          </Field>
        </div>
        <Field label="Email (OTP is sent here)">
          <Input type="email" value={f.email} onChange={set("email")} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Program">
            <Input value={f.program} onChange={set("program")} required />
          </Field>
          <Field label="Department">
            <Input value={f.department} onChange={set("department")} required />
          </Field>
          <Field label="Admission year">
            <Input type="number" value={f.admissionYear} onChange={set("admissionYear")} required />
          </Field>
          <Field label="Graduation year" hint="Leave empty if not graduated">
            <Input type="number" value={f.graduationYear} onChange={set("graduationYear")} />
          </Field>
          <Field label="CGPA (0–10)">
            <Input type="number" step="0.01" min="0" max="10" value={f.cgpa} onChange={set("cgpa")} required />
          </Field>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
