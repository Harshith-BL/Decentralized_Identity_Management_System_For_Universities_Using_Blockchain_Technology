import { Alert, Button, Card, Field, Input, PageHeader, api } from "@did/ui";
import { Link as RLink } from "react-router-dom";
import { FormEvent, useState } from "react";
import { linkMessage, walletFromMnemonic } from "../identity";
import { newEvent, useVault } from "../vault";

/** Flow A: prove you are a student (enrollment no. + email OTP) and that you hold the DID key. */
export default function LinkPage() {
  const { data, update } = useVault();
  const [enrollment, setEnrollment] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (!data) return null;

  if (data.linked || done)
    return (
      <>
        <PageHeader title="Link to university" />
        <Alert tone="success">
          Your wallet is linked to enrollment {data.linked?.enrollmentNumber ?? enrollment}. The university can now issue credentials to you.{" "}
          <RLink to="/" className="font-medium underline">
            Go to credentials
          </RLink>
        </Alert>
      </>
    );

  async function start(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ message: string; devOtp?: string }>("/api/onboarding/start", {
        method: "POST",
        body: { enrollmentNumber: enrollment.trim(), email: email.trim(), did: data!.did },
      });
      setDevOtp(r.devOtp ?? null);
      setSent(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // Sign a challenge with the wallet key so the university knows we hold this DID.
      const signer = walletFromMnemonic(data!.mnemonic);
      const signature = await signer.signMessage(linkMessage(data!.did, enrollment.trim(), otp.trim()));
      await api("/api/onboarding/verify", { method: "POST", body: { enrollmentNumber: enrollment.trim(), did: data!.did, otp: otp.trim(), signature } });
      await update((d) => ({
        ...d,
        linked: { enrollmentNumber: enrollment.trim(), at: new Date().toISOString() },
        timeline: [newEvent("did_linked", "Wallet linked to university record", { detail: `Enrollment ${enrollment.trim()}` }), ...d.timeline],
      }));
      setDone(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Link to university" description="Prove you are the student so the university can connect your DID to your record." />
      <Card className="max-w-lg">
        {!sent ? (
          <form onSubmit={start} className="space-y-4">
            <Field label="Enrollment number">
              <Input value={enrollment} onChange={(e) => setEnrollment(e.target.value)} placeholder="EN2021001" required autoFocus />
            </Field>
            <Field label="University email" hint="A 6-digit code is sent here.">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" loading={busy}>
              Send code
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            <Alert tone="info">If the details match our records, a code was sent to the registered email.</Alert>
            {devOtp && <Alert tone="warning">Demo mode: your code is {devOtp}. (A real deployment would only email it.)</Alert>}
            <Field label="6-digit code">
              <Input value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" maxLength={6} required autoFocus />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex gap-2">
              <Button type="submit" loading={busy}>
                Verify and link
              </Button>
              <Button type="button" variant="secondary" onClick={() => { setSent(false); setOtp(""); setError(""); }}>
                Start over
              </Button>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
