import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCopy, FileDown, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PersonPicker } from "../components/PersonPicker";
import { Badge, Button, Card, ErrorText, PageHeader, Select, Spinner, cx } from "../components/ui";
import { api, openPdf } from "../lib/api";
import { dateTime, fullName, money } from "../lib/format";
import type { Person, Quote } from "../lib/types";
import { statusTone } from "./Quotes";

export default function QuoteDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const quote = useQuery({ queryKey: ["quote", id], queryFn: () => api<Quote>(`/quotes/${id}`) });
  const person = useQuery({
    queryKey: ["person", quote.data?.person_id],
    queryFn: () => api<Person>(`/crm/people/${quote.data!.person_id}`),
    enabled: !!quote.data?.person_id,
  });
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Quote>(`/quotes/${id}`, { method: "PATCH", body }),
    onSuccess: (q) => qc.setQueryData(["quote", id], q),
  });
  const recalc = useMutation({ mutationFn: () => api<Quote>(`/quotes/${id}/recalculate`, { method: "POST" }), onSuccess: (q) => qc.setQueryData(["quote", id], q) });
  const del = useMutation({ mutationFn: () => api(`/quotes/${id}`, { method: "DELETE" }), onSuccess: () => navigate("/quotes") });

  if (quote.isLoading) return <Spinner />;
  if (!quote.data) return <ErrorText error={quote.error ?? "Quote not found"} />;
  const q = quote.data;
  const sel = q.selected;

  return (
    <div>
      <PageHeader
        title={`Quote #${q.id}`}
        subtitle={`${q.title}, saved ${dateTime(q.created_at)}`}
        actions={
          <>
            <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(await api<string>(`/quotes/${id}/text`)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              <ClipboardCopy size={16} aria-hidden="true" /> {copied ? "Copied" : "Copy text"}
            </Button>
            <Button variant="secondary" onClick={() => openPdf(`/quotes/${id}/pdf`)}><FileDown size={16} aria-hidden="true" /> PDF</Button>
            <Button variant="secondary" onClick={() => recalc.mutate()} disabled={recalc.isPending}><RefreshCw size={16} aria-hidden="true" /> Reprice today</Button>
            <Button variant="danger" onClick={() => confirm("Delete this quote?") && del.mutate()}><Trash2 size={16} aria-hidden="true" /> Delete</Button>
          </>
        }
      />
      <ErrorText error={patch.error || recalc.error || del.error} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Options" className="lg:col-span-2">
          <p className="mb-2 text-sm text-slate-600">Choose the option to present. It drives the PDF and text summary.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-2 py-2 font-medium">Type</th>
                  <th scope="col" className="px-2 py-2 font-medium">Lender</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Term</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Payment</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Due</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Choose</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.options.map((o, i) => {
                  const chosen = !!sel && sel.deal_type === o.deal_type && sel.lender_name === o.lender_name && sel.term === o.term;
                  return (
                    <tr key={i} className={cx(chosen && "bg-accent-soft")}>
                      <td className="px-2 py-2 capitalize">{o.deal_type}</td>
                      <td className="px-2 py-2">{o.lender_name}</td>
                      <td className="num px-2 py-2 text-right">{o.term || ""}</td>
                      <td className="num px-2 py-2 text-right font-medium">{o.deal_type === "cash" ? money(o.result.out_the_door) : money(o.monthly_payment)}</td>
                      <td className="num px-2 py-2 text-right">{money(o.due_at_signing)}</td>
                      <td className="px-2 py-2 text-right">
                        {chosen ? <Badge tone="teal">Chosen</Badge> : <Button size="sm" variant="secondary" onClick={() => patch.mutate({ selected_index: i })}>Choose</Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="space-y-5">
          <Card title="Customer">
            {q.person_id && person.data ? (
              <div className="space-y-2">
                <Link to={`/crm/people/${q.person_id}`} className="font-medium text-accent-strong hover:underline">{fullName(person.data)}</Link>
                <Button size="sm" variant="ghost" onClick={() => patch.mutate({ person_id: null })}>Remove customer</Button>
              </div>
            ) : (
              <PersonPicker value={null} onChange={(p) => p && patch.mutate({ person_id: p.id })} label="Attach to customer" />
            )}
          </Card>
          <Card title="Status">
            <div className="space-y-2">
              <Badge tone={statusTone(q.status)}>{q.status}</Badge>
              <Select aria-label="Quote status" value={q.status} onChange={(e) => patch.mutate({ status: e.target.value })}>
                {["draft", "sent", "accepted", "expired"].map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
          </Card>
          {sel && (
            <Card title="Chosen option">
              <p className="num text-2xl font-semibold">{sel.deal_type === "cash" ? money(sel.result.out_the_door) : `${money(sel.monthly_payment)}/mo`}</p>
              <p className="text-sm text-slate-700">{sel.lender_name}{sel.term ? `, ${sel.term} months` : ""}</p>
              <p className="mt-1 text-sm text-slate-700">Due at signing {money(sel.due_at_signing)}</p>
              {(sel.profit.front !== null || sel.profit.broker_fee > 0) && (
                <p className="mt-2 text-xs text-slate-600">Profit: front {money(sel.profit.front ?? 0)}, broker fee {money(sel.profit.broker_fee)}</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
