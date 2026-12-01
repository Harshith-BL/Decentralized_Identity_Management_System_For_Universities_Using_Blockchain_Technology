import { Alert, Button, Card, Field, Input, api } from "@did/ui";
import { Wallet } from "ethers";
import { FormEvent, useState } from "react";
import { addressFromDid, fetchOwnerInfo, signRotation, walletFromMnemonic } from "../identity";
import { newEvent, useVault } from "../vault";

/**
 * Key rotation: your DID stays the same (so every credential keeps working) but control moves to a NEW key
 * with a NEW 12-word phrase. You sign the change with your current key; the university's server pays the gas.
 */
export default function RotateKeys() {
  const { data, update, verifyPassword } = useVault();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<{ phrase: string; address: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (!data) return null;

  function start() {
    const w = Wallet.createRandom();
    setFresh({ phrase: w.mnemonic!.phrase, address: w.address });
    setSaved(false);
    setError("");
    setOpen(true);
  }

  async function rotate(e: FormEvent) {
    e.preventDefault();
    if (!fresh || !data) return;
    setBusy(true);
    setError("");
    try {
      if (!(await verifyPassword(pw))) throw new Error("Wrong password.");
      const identity = addressFromDid(data.did);
      const current = walletFromMnemonic(data.mnemonic);
      const info = await fetchOwnerInfo(identity);
      if (info.owner.toLowerCase() !== current.address.toLowerCase()) throw new Error("This wallet's key is not the current controller of your DID, so it cannot rotate it.");
      const signature = signRotation(current.privateKey, info, identity, fresh.address);
      await api("/api/did/rotate-owner", { method: "POST", body: { did: data.did, newOwner: fresh.address, signature } });
      // Only after the chain accepted it do we switch to the new key.
      await update((d) => ({
        ...d,
        mnemonic: fresh.phrase,
        timeline: [newEvent("keys_rotated", "Signing keys rotated", { detail: `New controller key ${fresh.address}` }), ...d.timeline],
      }));
      setDone(true);
      setOpen(false);
      setFresh(null);
      setPw("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-2 font-medium">Rotate keys</h2>
      <p className="mb-3 text-sm text-slate-600">
        Use this if you think your recovery phrase or device may be exposed. Your DID and credentials stay the same, but control moves to a brand-new key and phrase. The old phrase stops working for presentations.
      </p>
      {done && <Alert tone="success">Keys rotated. Your NEW recovery phrase is now the one shown under Recovery phrase above. When restoring on a new device, you will also need your DID.</Alert>}
      {!open && (
        <Button variant="secondary" onClick={start} className="mt-2">
          Rotate my keys
        </Button>
      )}
      {open && fresh && (
        <form onSubmit={rotate} className="mt-3 space-y-4">
          <Alert tone="warning">Write down these NEW 12 words first. After rotation they are the only way to recover this identity.</Alert>
          <div className="grid grid-cols-3 gap-2">
            {fresh.phrase.split(" ").map((w, i) => (
              <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                <span className="mr-2 text-xs text-slate-400">{i + 1}</span>
                <span className="font-mono">{w}</span>
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I have written down the NEW 12 words
          </label>
          <Field label="Wallet password">
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={!saved}>
              Rotate now
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setOpen(false); setFresh(null); }}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
