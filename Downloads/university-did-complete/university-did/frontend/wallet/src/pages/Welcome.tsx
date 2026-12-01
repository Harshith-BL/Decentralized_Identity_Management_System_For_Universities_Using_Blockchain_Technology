import { Button, Card } from "@did/ui";
import { useNavigate } from "react-router-dom";

export default function Welcome() {
  const nav = useNavigate();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-2xl font-semibold text-indigo-700">Student Wallet</div>
          <p className="mt-2 text-sm text-slate-500">Keep your university credentials on your own device. Only you decide who sees them.</p>
        </div>
        <div className="space-y-3">
          <Button className="w-full" onClick={() => nav("/create")}>
            Create a new wallet
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => nav("/restore")}>
            Restore from 12-word phrase
          </Button>
        </div>
        <p className="mt-5 text-xs text-slate-500">Your keys are created in this browser and never sent to the university or any server.</p>
      </Card>
    </div>
  );
}
