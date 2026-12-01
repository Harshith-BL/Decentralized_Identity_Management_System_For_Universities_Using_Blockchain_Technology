import { Shell } from "@did/ui";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import NewRequest from "./pages/NewRequest";
import RequestView from "./pages/RequestView";

const link = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`;

export default function App() {
  return (
    <Shell
      title="Employer Verification Portal"
      subtitle="Verifier"
      nav={
        <NavLink to="/" end className={link}>
          New verification
        </NavLink>
      }
      right={<span className="text-xs text-slate-500">No university contact needed</span>}
    >
      <Routes>
        <Route path="/" element={<NewRequest />} />
        <Route path="/request/:id" element={<RequestView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
