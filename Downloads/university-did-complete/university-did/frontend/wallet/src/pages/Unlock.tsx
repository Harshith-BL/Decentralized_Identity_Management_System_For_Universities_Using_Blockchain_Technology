import { Alert, Button, Card, Field, Input, shortHash } from "@did/ui";
import { FormEvent, useState } from "react";
import { useVault } from "../vault";

export default function Unlock() {
  const { unlock, publicDid } = useVault();
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await unlock(pw);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <div className="mb-5 text-center">
          <div className="text-xl font-semibold text-indigo-700">Student Wallet</div>
          {publicDid && <p className="mt-2 break-all font-mono text-xs text-slate-500">{shortHash(publicDid)}</p>}
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Wallet password">
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" loading={busy} className="w-full">
            Unlock
          </Button>
        </form>
      </Card>
    </div>
  );
}
