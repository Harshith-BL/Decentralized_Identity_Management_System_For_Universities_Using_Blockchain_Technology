import { Alert, Button, Card, Field, Input, PageHeader, QRCodeBox } from "@did/ui";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useVault } from "../vault";
import RotateKeys from "./RotateKeys";

export default function Settings() {
  const { data, verifyPassword, destroy } = useVault();
  const nav = useNavigate();
  const [pw, setPw] = useState("");
  const [phrase, setPhrase] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [del, setDel] = useState("");
  const [copied, setCopied] = useState(false);

  if (!data) return null;

  async function reveal(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (await verifyPassword(pw)) setPhrase(data!.mnemonic);
    else setError("Wrong password.");
    setPw("");
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-2xl space-y-4">
        <Card>
          <h2 className="mb-2 font-medium">Your identity</h2>
          <div className="break-all rounded-lg bg-slate-50 p-3 font-mono text-xs">{data.did}</div>
          <div className="mt-3 flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(data.did).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy DID"}
            </Button>
            <QRCodeBox value={data.did} size={96} />
          </div>
          <p className="mt-3 text-xs text-slate-500">{data.linked ? `Linked to enrollment ${data.linked.enrollmentNumber}.` : "Not linked to a university record yet."}</p>
        </Card>

        <Card>
          <h2 className="mb-2 font-medium">Recovery phrase</h2>
          {phrase ? (
            <div className="space-y-3">
              <Alert tone="warning">Make sure nobody can see your screen.</Alert>
              <div className="grid grid-cols-3 gap-2">
                {phrase.split(" ").map((w, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                    <span className="mr-2 text-xs text-slate-400">{i + 1}</span>
                    <span className="font-mono">{w}</span>
                  </div>
                ))}
              </div>
              <Button variant="secondary" onClick={() => setPhrase(null)}>
                Hide
              </Button>
            </div>
          ) : (
            <form onSubmit={reveal} className="space-y-3">
              <Field label="Enter your password to view the 12 words">
                <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required />
              </Field>
              {error && <Alert tone="error">{error}</Alert>}
              <Button type="submit" variant="secondary">
                Show phrase
              </Button>
            </form>
          )}
        </Card>

        <RotateKeys />

        <Card>
          <h2 className="mb-2 font-medium text-red-700">Delete wallet from this device</h2>
          <p className="mb-3 text-sm text-slate-600">Removes your keys and credentials from this browser. You can only get your identity back with the 12-word phrase.</p>
          <div className="flex items-end gap-2">
            <Field label='Type "DELETE" to confirm'>
              <Input value={del} onChange={(e) => setDel(e.target.value)} />
            </Field>
            <Button
              variant="danger"
              disabled={del !== "DELETE"}
              onClick={async () => {
                await destroy();
                nav("/");
              }}
            >
              Delete
            </Button>
          </div>
        </Card>
      </div>
    </>
  );
}
