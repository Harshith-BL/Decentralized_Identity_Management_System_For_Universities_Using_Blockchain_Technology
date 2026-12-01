import { Button, Loading, Shell } from "@did/ui";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import CreateWallet from "./pages/CreateWallet";
import CredentialView from "./pages/CredentialView";
import Home from "./pages/Home";
import Link from "./pages/Link";
import Offer from "./pages/Offer";
import Present from "./pages/Present";
import RestoreWallet from "./pages/RestoreWallet";
import Scan from "./pages/Scan";
import Settings from "./pages/Settings";
import Timeline from "./pages/Timeline";
import Unlock from "./pages/Unlock";
import Welcome from "./pages/Welcome";
import { useVault } from "./vault";

const link = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`;

export default function App() {
  const { status, lock } = useVault();

  if (status === "loading") return <Loading text="Opening wallet…" />;

  if (status === "empty")
    return (
      <Routes>
        <Route path="/create" element={<CreateWallet />} />
        <Route path="/restore" element={<RestoreWallet />} />
        <Route path="*" element={<Welcome />} />
      </Routes>
    );

  if (status === "locked") return <Unlock />;

  return (
    <Shell
      title="Student Wallet"
      subtitle="Holder"
      nav={
        <>
          <NavLink to="/" end className={link}>
            Credentials
          </NavLink>
          <NavLink to="/scan" className={link}>
            Scan QR
          </NavLink>
          <NavLink to="/timeline" className={link}>
            Timeline
          </NavLink>
          <NavLink to="/settings" className={link}>
            Settings
          </NavLink>
        </>
      }
      right={
        <Button variant="secondary" onClick={lock}>
          Lock
        </Button>
      }
    >
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/credential/:id" element={<CredentialView />} />
        <Route path="/offer" element={<Offer />} />
        <Route path="/present" element={<Present />} />
        <Route path="/scan" element={<Scan />} />
        <Route path="/link" element={<Link />} />
        <Route path="/timeline" element={<Timeline />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
