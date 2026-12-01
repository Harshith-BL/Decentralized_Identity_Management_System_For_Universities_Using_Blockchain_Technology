import { Alert, Button, Card, Field, Input } from "@did/ui";
import { Wallet } from "ethers";
import { FormEvent, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchDidNetwork, makeDid } from "../identity";
import { useVault } from "../vault";

type Step = "password" | "phrase" | "confirm";

export default function CreateWallet() {
  const nav = useNavigate();
  const { createWallet } = useVault();
  const [step, setStep] = useState<Step>("password");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [id, setId] = useState<{ mnemonic: string; address: string; did: string } | null>(null);
  const [answers, setAnswers] = useState(["", ""]);

  const words = id?.mnemonic.split(" ") ?? [];
  // Two random word positions to check the user really wrote the phrase down.
  const checks = useMemo(() => {
    const a = Math.floor(Math.random() * 6);
    const b = 6 + Math.floor(Math.random() * 6);
    return [a, b];
  }, []);

  async function next(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (pw.length < 8) return setError("Password must be at least 8 characters.");
    if (pw !== pw2) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const network = await fetchDidNetwork();
      const w = Wallet.createRandom();
      setId({ mnemonic: w.mnemonic!.phrase, address: w.address, did: makeDid(network, w.address) });
      setStep("phrase");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setError("");
    if (answers[0].trim().toLowerCase() !== words[checks[0]] || answers[1].trim().toLowerCase() !== words[checks[1]]) {
      return setError("Those words do not match. Check your written copy and try again.");
    }
    setBusy(true);
    try {
      await createWallet(pw, id, "created");
      nav("/", { replace: true });
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-lg">
        <h1 className="mb-1 text-lg font-semibold">Create your wallet</h1>
        <p className="mb-4 text-sm text-slate-500">Step {step === "password" ? 1 : step === "phrase" ? 2 : 3} of 3</p>

        {step === "password" && (
          <form onSubmit={next} className="space-y-4">
            <Field label="Wallet password" hint="Encrypts your keys and credentials on this device. We cannot recover it for you.">
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus />
            </Field>
            <Field label="Confirm password">
              <Input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex justify-between">
              <Button type="button" variant="ghost" onClick={() => nav("/")}>
                Back
              </Button>
              <Button type="submit" loading={busy}>
                Continue
              </Button>
            </div>
          </form>
        )}

        {step === "phrase" && id && (
          <div className="space-y-4">
            <Alert tone="warning">
              Write these 12 words on paper, in order. Anyone with them controls your identity. If you lose this device, they are the only way to recover your wallet. Never share or screenshot them.
            </Alert>
            <div className="grid grid-cols-3 gap-2">
              {words.map((w, i) => (
                <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="mr-2 text-xs text-slate-400">{i + 1}</span>
                  <span className="font-mono">{w}</span>
                </div>
              ))}
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Your DID: <span className="break-all font-mono">{id.did}</span>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I have written down my 12 words
            </label>
            <div className="flex justify-end">
              <Button disabled={!saved} onClick={() => setStep("confirm")}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {step === "confirm" && (
          <form onSubmit={finish} className="space-y-4">
            <p className="text-sm text-slate-600">To confirm you saved them, enter these two words from your phrase.</p>
            {checks.map((pos, i) => (
              <Field key={pos} label={`Word #${pos + 1}`}>
                <Input value={answers[i]} onChange={(e) => setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))} autoComplete="off" required />
              </Field>
            ))}
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep("phrase")}>
                Show words again
              </Button>
              <Button type="submit" loading={busy}>
                Create wallet
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
