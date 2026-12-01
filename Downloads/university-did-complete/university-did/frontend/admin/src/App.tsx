import { Button, Shell } from "@did/ui";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import Audit from "./pages/Audit";
import Credentials from "./pages/Credentials";
import Login from "./pages/Login";
import Students from "./pages/Students";

const link = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`;

export default function App() {
  const { admin, logout } = useAuth();
  if (!admin) return <Login />;

  return (
    <Shell
      title="University Admin Portal"
      subtitle="Issuer"
      nav={
        <>
          <NavLink to="/students" className={link}>
            Students
          </NavLink>
          <NavLink to="/credentials" className={link}>
            Credentials
          </NavLink>
          <NavLink to="/audit" className={link}>
            Audit log
          </NavLink>
        </>
      }
      right={
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <span className="hidden sm:inline">{admin.email}</span>
          <Button variant="secondary" onClick={logout}>
            Sign out
          </Button>
        </div>
      }
    >
      <Routes>
        <Route path="/students" element={<Students />} />
        <Route path="/credentials" element={<Credentials />} />
        <Route path="/audit" element={<Audit />} />
        <Route path="*" element={<Navigate to="/students" replace />} />
      </Routes>
    </Shell>
  );
}
