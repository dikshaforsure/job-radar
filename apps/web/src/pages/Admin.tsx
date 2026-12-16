import { useQuery } from "@tanstack/react-query";
import { Empty, Notice, PageTitle, Panel, Skeleton } from "../components/ui";
import { ApiError, api } from "../lib/api";

interface Stats {
  jobs: { open: number; india: number; indiaTech: number; indiaTechEntry: number; fresh7d: number; aiStructured: number };
  boards: { active: number; failing: number; stale: number };
  ai24h: { runs: number; failures: number; cacheHits: number; costUsd: number };
}

const nf = new Intl.NumberFormat("en-IN");

function Table({ title, rows }: { title: string; rows: [string, string | number, string?][] }) {
  return (
    <Panel className="p-4">
      <h2 className="mb-2 text-[17px] font-bold">{title}</h2>
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([label, value, note]) => (
            <tr key={label} className="border-b border-dashed border-inland-200 last:border-0">
              <th scope="row" className="py-2 text-left font-normal text-inland-600">
                {label}
                {note && <span className="block text-[13px] text-inland-400">{note}</span>}
              </th>
              <td className="tnum py-2 text-right text-[15px] font-semibold">{typeof value === "number" ? nf.format(value) : value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

export function AdminPage() {
  const q = useQuery({ queryKey: ["admin-stats"], queryFn: () => api<Stats>("/admin/stats"), refetchInterval: 60_000 });
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError)
    return q.error instanceof ApiError && q.error.status === 403 ? (
      <Empty title="Admins only">This page is for the people running Job Radar.</Empty>
    ) : (
      <Notice tone="fail">{q.error.message}</Notice>
    );
  const { jobs, boards, ai24h } = q.data;
  return (
    <>
      <PageTitle sub="Job supply is the number that matters: open, India, tech, entry-level roles.">Supply and health</PageTitle>
      <div className="grid gap-4 md:grid-cols-3">
        <Table
          title="Jobs"
          rows={[
            ["Open postings", jobs.open],
            ["Open to India", jobs.india],
            ["India, tech", jobs.indiaTech],
            ["India, tech, entry-level", jobs.indiaTechEntry, "What students can see"],
            ["Of those, new in 7 days", jobs.fresh7d],
            ["Read by AI", jobs.aiStructured],
          ]}
        />
        <Table
          title="Company boards"
          rows={[
            ["Active", boards.active],
            ["Failing", boards.failing, "Last fetch errored"],
            ["Stale", boards.stale, "Not fetched in 3 hours"],
          ]}
        />
        <Table
          title="AI, last 24 hours"
          rows={[
            ["Calls", ai24h.runs],
            ["Failed", ai24h.failures],
            ["Served from cache", ai24h.cacheHits],
            ["Estimated cost", `$${ai24h.costUsd.toFixed(3)}`],
          ]}
        />
      </div>
    </>
  );
}
