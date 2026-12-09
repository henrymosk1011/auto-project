import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, Empty, Input, PageHeader, Spinner, Stat } from "../components/ui";
import { CrmBar } from "../components/SectionNav";
import { api } from "../lib/api";
import { money0 } from "../lib/format";

type Bucket = Record<string, { deals: number; front_profit: number; broker_fee: number; total_profit: number }>;
type Report = {
  totals: { deals: number; profit: number; avg_profit: number; leases: number; finance: number; cash: number };
  by_month: Bucket; by_user: Bucket; by_source: Bucket; by_lender: Bucket; by_deal_type: Bucket;
  pipeline: { stage: string; count: number }[];
};

function BarList({ data, valueKey = "total_profit", format = money0 }: { data: Bucket; valueKey?: "total_profit" | "deals"; format?: (n: number) => string }) {
  const rows = Object.entries(data).sort((a, b) => b[1][valueKey] - a[1][valueKey]);
  if (!rows.length) return <Empty title="No closed deals in this range" />;
  const max = Math.max(...rows.map(([, v]) => v[valueKey]), 1);
  return (
    <ul className="space-y-2">
      {rows.map(([k, v]) => (
        <li key={k}>
          <div className="flex justify-between text-sm">
            <span className="text-fg">{k}</span>
            <span className="num font-medium text-fg">{format(v[valueKey])} <span className="font-normal text-muted">({v.deals})</span></span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-surface-3" aria-hidden="true">
            <div className="h-2 rounded-full bg-accent" style={{ width: `${(v[valueKey] / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Reports() {
  const year = new Date().getFullYear();
  const [start, setStart] = useState(`${year}-01-01`);
  const [end, setEnd] = useState(new Date().toISOString().slice(0, 10));
  const r = useQuery({ queryKey: ["reports", start, end], queryFn: () => api<Report>(`/crm/reports?start=${start}&end=${end}`) });
  const months = Object.entries(r.data?.by_month ?? {});
  const maxMonth = Math.max(...months.map(([, v]) => v.total_profit), 1);
  return (
    <div>
      <CrmBar />
      <PageHeader
        title="Reports"
        subtitle="Closed deals and profit. Profit is front gross plus broker fee."
        actions={
          <div className="flex items-end gap-2">
            <Input label="From" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            <Input label="To" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        }
      />
      {!r.data ? (
        <Spinner />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Deals" value={r.data.totals.deals} sub={`${r.data.totals.leases} lease, ${r.data.totals.finance} finance, ${r.data.totals.cash} cash`} />
            <Stat label="Profit" value={money0(r.data.totals.profit)} />
            <Stat label="Avg per deal" value={money0(r.data.totals.avg_profit)} />
            <Stat label="In pipeline" value={r.data.pipeline.reduce((a, s) => a + s.count, 0)} />
          </div>
          <Card title="Profit by month">
            {months.length ? (
              <div className="flex h-48 items-end gap-2" role="img" aria-label={`Profit by month: ${months.map(([m, v]) => `${m} ${money0(v.total_profit)}`).join(", ")}`}>
                {months.map(([m, v]) => (
                  <div key={m} className="flex flex-1 flex-col items-center gap-1">
                    <span className="num text-xs text-fg-2">{money0(v.total_profit)}</span>
                    <div className="w-full max-w-12 rounded-t-md bg-accent" style={{ height: `${Math.max((v.total_profit / maxMonth) * 140, 4)}px` }} />
                    <span className="text-xs text-muted">{m.slice(5)}/{m.slice(2, 4)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="No closed deals in this range" />
            )}
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="By salesperson"><BarList data={r.data.by_user} /></Card>
            <Card title="By lead source"><BarList data={r.data.by_source} /></Card>
            <Card title="By lender"><BarList data={r.data.by_lender} /></Card>
            <Card title="Pipeline now">
              <ul className="space-y-1.5 text-sm">
                {r.data.pipeline.map((s) => <li key={s.stage} className="flex justify-between"><span>{s.stage}</span><span className="num font-medium">{s.count}</span></li>)}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
