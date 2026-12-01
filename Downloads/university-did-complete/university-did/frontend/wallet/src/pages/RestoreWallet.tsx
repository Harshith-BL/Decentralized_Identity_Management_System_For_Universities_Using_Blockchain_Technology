import { Alert, Button, Card, Field, Input } from "@did/ui";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DID_REGEX, addressFromDid, fetchDidNetwork, fetchOwnerInfo, makeDid, walletFromMnemonic } from "../identity";
import { useVault } from "../vault";

export default function RestoreWallet() {
  const nav = useNavigate();
  const { createWallet } = useVault();
  const [phrase, setPhrase] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [didInput, setDidInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (pw.length < 8) return setError("Password must be at least 8 characters.");
    if (pw !== pw2) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const w = walletFromMnemonic(phrase);
      const network = await fetchDidNetwork();
      const typed = didInput.trim();
      if (typed && !DID_REGEX.test(typed)) throw new Error("That does not look like a valid did:ethr identifier.");
      const did = typed || makeDid(network, w.address);
      // Make sure this phrase really controls the DID right now (it may have been rotated to a newer key).
      const info = await fetchOwnerInfo(addressFromDid(did));
      if (info.owner.toLowerCase() !== w.address.toLowerCase()) {
        throw new Error(
          typed
            ? "This phrase does not currently control that DID."
            : "The key behind this phrase has been rotated and no longer controls its DID. If you rotated your keys, enter your DID below and use your NEWEST phrase."
        );
      }
      await createWallet(pw, { mnemonic: w.mnemonic!.phrase, address: addressFromDid(did), did }, "restored");
      nav("/", { replace: true });
    } catch (err: any) {
      setError(err.message?.includes("invalid mnemonic") || err.message?.includes("invalid BIP39") ? "That recovery phrase is not valid. Check the words and their order." : err.message);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-lg">
        <h1 className="mb-1 text-lg font-semibold">Restore your wallet</h1>
        <p className="mb-4 text-sm text-slate-500">Enter your 12-word phrase. You get the same DID back and can set a new password.</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="12-word recovery phrase" hint="Separate words with spaces.">
            <textarea
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              rows={3}
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </Field>
          <Field label="Your DID (only if you rotated your keys)" hint="Leave empty if you never rotated. It is shown under Settings.">
            <Input value={didInput} onChange={(e) => setDidInput(e.target.value)} placeholder="did:ethr:hardhat:0x…" spellCheck={false} />
          </Field>
          <Field label="New wallet password">
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required />
          </Field>
          <Field label="Confirm password">
            <Input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
          </Field>
          <Alert tone="info">Restoring brings back your identity and keys. Credentials were stored only on your old device, so ask the university to re-issue them.</Alert>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex justify-between">
            <Button type="button" variant="ghost" onClick={() => nav("/")}>
              Back
            </Button>
            <Button type="submit" loading={busy}>
              Restore
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
