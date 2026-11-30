import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Empty, Input, PageHeader, Spinner } from "../components/ui";
import { api, type Page } from "../lib/api";
import { date, money } from "../lib/format";
import type { Quote } from "../lib/types";

export const statusTone = (s: string) => (s === "accepted" ? "green" : s === "sent" ? "blue" : s === "expired" ? "red" : "slate") as "green" | "blue" | "red" | "slate";

export default function Quotes() {
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["quotes", q], queryFn: () => api<Page<Quote>>(`/quotes?limit=100${q ? `&q=${encodeURIComponent(q)}` : ""}`) });
  return (
    <div>
      <PageHeader
        title="Quotes"
        subtitle="Saved quotes with the numbers frozen at the time you saved them."
        actions={<Link to="/calculate" className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-strong"><Plus size={16} aria-hidden="true" /> New quote</Link>}
      />
      <Input placeholder="Search by vehicle or title" aria-label="Search quotes" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3 max-w-xs" />
      {list.isLoading ? (
        <Spinner />
      ) : !list.data?.items.length ? (
        <Empty title="No quotes yet">Run the calculator and save a quote.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Quote</th>
                <th scope="col" className="px-3 py-2 font-medium">Type</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Payment</th>
                <th scope="col" className="px-3 py-2 font-medium">Lender</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Saved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.data.items.map((qt) => (
                <tr key={qt.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <Link to={`/quotes/${qt.id}`} className="font-medium text-accent-strong hover:underline">#{qt.id} {qt.title}</Link>
                  </td>
                  <td className="px-3 py-2 capitalize">{qt.selected?.deal_type ?? "Not chosen"}</td>
                  <td className="num px-3 py-2 text-right">{qt.selected ? (qt.selected.deal_type === "cash" ? money(qt.selected.result.out_the_door) : `${money(qt.selected.monthly_payment)}/mo`) : ""}</td>
                  <td className="px-3 py-2">{qt.selected?.lender_name}{qt.selected?.term ? `, ${qt.selected.term} mo` : ""}</td>
                  <td className="px-3 py-2"><Badge tone={statusTone(qt.status)}>{qt.status}</Badge></td>
                  <td className="px-3 py-2 text-slate-700">{date(qt.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
