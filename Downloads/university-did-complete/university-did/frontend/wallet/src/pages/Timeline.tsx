import { Badge, Empty, PageHeader, fmtDate } from "@did/ui";
import { useVault } from "../vault";

const tone: Record<string, "green" | "indigo" | "red" | "amber" | "slate"> = {
  issued: "green",
  shared: "indigo",
  revoked: "red",
  did_linked: "amber",
  wallet_created: "slate",
  wallet_restored: "slate",
};
const label: Record<string, string> = {
  issued: "Issued",
  shared: "Shared",
  revoked: "Revoked",
  did_linked: "Linked",
  wallet_created: "Wallet",
  wallet_restored: "Wallet",
};

export default function Timeline() {
  const { data } = useVault();
  if (!data) return null;
  return (
    <>
      <PageHeader title="Timeline" description="Everything that happened to your credentials, kept only on this device." />
      {data.timeline.length === 0 ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <ol className="relative max-w-2xl space-y-4 border-l border-slate-200 pl-6">
          {data.timeline.map((e) => (
            <li key={e.id} className="relative">
              <span className="absolute -left-[31px] top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-slate-50" />
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={tone[e.kind] ?? "slate"}>{label[e.kind] ?? e.kind}</Badge>
                <span className="text-sm font-medium">{e.title}</span>
              </div>
              {e.detail && <div className="mt-0.5 break-all text-xs text-slate-500">{e.detail}</div>}
              <div className="mt-0.5 text-xs text-slate-400">{fmtDate(e.at)}</div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
