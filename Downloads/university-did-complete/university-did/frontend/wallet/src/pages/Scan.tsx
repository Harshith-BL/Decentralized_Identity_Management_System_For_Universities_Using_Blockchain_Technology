import { Alert, Button, Card, Field, Input, PageHeader, QRScanner } from "@did/ui";
import { toStoredCredential, TYPE_LABELS } from "../jwt";
import { newEvent, useVault } from "../vault";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

/** Turns scanned/pasted text into an in-app route. Phase 5 adds presentation requests here. */
export function routeFor(text: string): string | null {
  try {
    const t = text.trim();
    if (t.startsWith("university-did://offer?")) return `/offer?${t.slice("university-did://offer?".length)}`;
    if (t.startsWith("university-did://present?")) return `/present?${t.slice("university-did://present?".length)}`;
    const u = new URL(t);
    if (u.hash.startsWith("#/offer?")) return `/offer?${u.hash.slice("#/offer?".length)}`;
    if (u.hash.startsWith("#/present?")) return `/present?${u.hash.slice("#/present?".length)}`;
  } catch {
    /* not a URL */
  }
  return null;
}

export default function Scan() {
  const nav = useNavigate();
  const { data, update } = useVault();
  const [tokens, setTokens] = useState("");
  const [importMsg, setImportMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [camera, setCamera] = useState(false);
  const [paste, setPaste] = useState("");
  const [error, setError] = useState("");

  function handle(text: string) {
    const r = routeFor(text);
    if (r) nav(r);
    else {
      setCamera(false);
      setError("That QR code is not a credential offer or verification request this wallet understands.");
    }
  }

  async function importTokens() {
    if (!data) return;
    const lines = tokens.split(/\s+/).filter((l) => l.length > 20);
    const added = [] as ReturnType<typeof toStoredCredential>[];
    const problems: string[] = [];
    for (const l of lines) {
      try {
        const c = toStoredCredential(l, data.did);
        if (data.credentials.some((x) => x.id === c.id) || added.some((x) => x.id === c.id)) continue;
        added.push(c);
      } catch (e: any) {
        problems.push(e.message);
      }
    }
    if (added.length) {
      await update((d) => ({
        ...d,
        credentials: [...added, ...d.credentials],
        timeline: [...added.map((c) => newEvent("issued", `Imported ${TYPE_LABELS[c.type] ?? c.type}`, { credentialId: c.id })), ...d.timeline],
      }));
    }
    setImportMsg(
      problems.length && !added.length
        ? { tone: "error", text: problems[0] }
        : { tone: "success", text: `Imported ${added.length} credential(s).${problems.length ? ` ${problems.length} skipped: ${problems[0]}` : ""}` }
    );
    if (added.length) setTokens("");
  }

  return (
    <>
      <PageHeader title="Scan a QR code" description="Scan a university offer to receive a credential, or an employer request to share one." />
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-medium">Use the camera</h2>
          {camera ? <QRScanner onResult={handle} /> : <Button onClick={() => { setError(""); setCamera(true); }}>Start camera</Button>}
        </Card>
        <Card>
          <h2 className="mb-3 font-medium">Or paste the link</h2>
          <Field label="Link">
            <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="university-did://… or the link you were sent" />
          </Field>
          <div className="mt-3">
            <Button variant="secondary" disabled={!paste.trim()} onClick={() => handle(paste)}>
              Open
            </Button>
          </div>
        </Card>
      </div>
      <div className="mt-4 max-w-3xl">
        <Card>
          <h2 className="mb-1 font-medium">Import credentials (advanced)</h2>
          <p className="mb-3 text-xs text-slate-500">Paste credential text, one per line, for example from a demo kit. It is only accepted if it was issued to your DID.</p>
          <textarea
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500"
            rows={3}
            value={tokens}
            onChange={(e) => setTokens(e.target.value)}
            spellCheck={false}
          />
          <div className="mt-2 flex items-center gap-3">
            <Button variant="secondary" disabled={!tokens.trim()} onClick={importTokens}>
              Import
            </Button>
            {importMsg && <span className={`text-sm ${importMsg.tone === "success" ? "text-green-700" : "text-red-700"}`}>{importMsg.text}</span>}
          </div>
        </Card>
      </div>
      {error && (
        <div className="mt-4 max-w-3xl">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
    </>
  );
}
