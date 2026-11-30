import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PersonPicker } from "../components/PersonPicker";
import { Badge, Button, ErrorText, Input, Modal, PageHeader, Select, Spinner, Textarea, cx } from "../components/ui";
import { api, type Page } from "../lib/api";
import { date, dateTime, money } from "../lib/format";
import type { Opportunity, Person, Quote, Stage } from "../lib/types";

function Card({ o, onOpen }: { o: Opportunity; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: o.id });
  return (
    <div
      ref={setNodeRef}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cx("rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm", isDragging && "z-10 opacity-80 shadow-lg")}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="text-left">
          <p className="text-sm font-medium text-slate-900 hover:underline">{o.person_name}</p>
          {o.title && <p className="line-clamp-2 text-xs text-slate-700">{o.title}</p>}
        </button>
        <button
          type="button"
          {...listeners}
          {...attributes}
          aria-label={`Move ${o.person_name}. Press space, then arrow keys, then space to drop.`}
          className="cursor-grab touch-none rounded px-1 text-slate-500 hover:bg-slate-100 active:cursor-grabbing"
        >
          <span aria-hidden="true">⠿</span>
        </button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {o.is_renewal && <Badge tone="amber">Renewal</Badge>}
        {o.sold_on && <Badge tone="green">Sold {date(o.sold_on)}</Badge>}
        {o.source && <Badge>{o.source}</Badge>}
      </div>
    </div>
  );
}

function Column({ stage, items, onOpen }: { stage: Stage; items: Opportunity[]; onOpen: (o: Opportunity) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage-${stage.id}` });
  return (
    <section ref={setNodeRef} aria-label={stage.name} className={cx("flex w-72 shrink-0 flex-col rounded-xl bg-slate-100 p-2", isOver && "ring-2 ring-accent")}>
      <header className="mb-2 flex items-center gap-2 px-1">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: stage.color }} aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-900">{stage.name}</h2>
        <span className="num ml-auto text-xs text-slate-600">{items.length}</span>
      </header>
      <div className="flex min-h-24 flex-col gap-2">
        {items.map((o) => <Card key={o.id} o={o} onOpen={() => onOpen(o)} />)}
      </div>
    </section>
  );
}

function OpportunityPanel({ id, stages, onClose }: { id: number; stages: Stage[]; onClose: () => void }) {
  const qc = useQueryClient();
  const opp = useQuery({ queryKey: ["opp", id], queryFn: () => api<Opportunity & { quotes: Quote[]; activities: any[]; notes: string }>(`/crm/opportunities/${id}`) });
  const [note, setNote] = useState("");
  const [sale, setSale] = useState<Record<string, string>>({ sold_on: new Date().toISOString().slice(0, 10), deal_type: "lease", front_profit: "", broker_fee: "", quote_id: "" });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["opp", id] });
    qc.invalidateQueries({ queryKey: ["opps"] });
  };
  const patch = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/crm/opportunities/${id}`, { method: "PATCH", body }), onSuccess: refresh });
  const addNote = useMutation({ mutationFn: () => api("/crm/activities", { body: { opportunity_id: id, kind: "note", body: note } }), onSuccess: () => { setNote(""); refresh(); } });
  const recordSale = useMutation({
    mutationFn: () =>
      api(`/crm/opportunities/${id}/sale`, {
        body: {
          sold_on: sale.sold_on, deal_type: sale.deal_type, front_profit: Number(sale.front_profit || 0), broker_fee: Number(sale.broker_fee || 0),
          quote_id: sale.quote_id ? Number(sale.quote_id) : null,
        },
      }),
    onSuccess: refresh,
  });
  const reverse = useMutation({ mutationFn: () => api(`/crm/opportunities/${id}/reverse_sale`, { method: "POST" }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api(`/crm/opportunities/${id}`, { method: "DELETE" }), onSuccess: () => { refresh(); onClose(); } });

  if (!opp.data) return <Spinner />;
  const o = opp.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={`/crm/people/${o.person_id}`} className="font-medium text-accent-strong hover:underline">Open {o.person_name}</Link>
        <Link to={`/calculate`} className="text-sm font-medium text-accent-strong hover:underline">New quote</Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Select label="Stage" value={o.stage_id} onChange={(e) => patch.mutate({ stage_id: Number(e.target.value) })}>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input label="Title" defaultValue={o.title} onBlur={(e) => e.target.value !== o.title && patch.mutate({ title: e.target.value })} />
      </div>
      {o.quotes.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-600">Quotes</p>
          <ul className="space-y-1 text-sm">
            {o.quotes.map((q) => (
              <li key={q.id}><Link to={`/quotes/${q.id}`} className="text-accent-strong hover:underline">#{q.id} {q.title}</Link> {q.selected && <span className="num text-slate-700">{money(q.selected.monthly_payment)}/mo</span>}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="rounded-lg border border-slate-200 p-3">
        {o.sold_on ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">Sold {date(o.sold_on)}, {o.deal_type}{o.lender ? ` with ${o.lender}` : ""}. Profit {money(o.front_profit + o.broker_fee)}</p>
            <Button size="sm" variant="danger" onClick={() => confirm("Reverse this sale?") && reverse.mutate()}>Reverse sale</Button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); recordSale.mutate(); }} className="grid grid-cols-2 gap-3">
            <p className="col-span-2 text-sm font-semibold text-slate-900">Record sale</p>
            <Input label="Sold on" type="date" required value={sale.sold_on} onChange={(e) => setSale({ ...sale, sold_on: e.target.value })} />
            <Select label="Deal type" value={sale.deal_type} onChange={(e) => setSale({ ...sale, deal_type: e.target.value })}>
              <option value="lease">Lease</option><option value="finance">Finance</option><option value="cash">Cash</option>
            </Select>
            <Input label="Front profit" type="number" value={sale.front_profit} onChange={(e) => setSale({ ...sale, front_profit: e.target.value })} />
            <Input label="Broker fee" type="number" value={sale.broker_fee} onChange={(e) => setSale({ ...sale, broker_fee: e.target.value })} />
            {o.quotes.length > 0 && (
              <Select label="From quote" className="col-span-2" value={sale.quote_id} onChange={(e) => setSale({ ...sale, quote_id: e.target.value })}>
                <option value="">None</option>
                {o.quotes.map((q) => <option key={q.id} value={q.id}>#{q.id} {q.title}</option>)}
              </Select>
            )}
            <div className="col-span-2 flex justify-end"><Button type="submit" disabled={recordSale.isPending}>Mark sold</Button></div>
          </form>
        )}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(); }} className="space-y-2">
        <Textarea label="Add a note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex justify-end"><Button type="submit" size="sm" disabled={!note.trim()}>Add note</Button></div>
      </form>
      <ul className="space-y-2">
        {o.activities.map((a: any) => (
          <li key={a.id} className="border-l-2 border-slate-200 pl-3 text-sm">
            <p className="whitespace-pre-wrap text-slate-900">{a.body}</p>
            <p className="text-xs text-slate-600">{a.kind}, {dateTime(a.created_at)}</p>
          </li>
        ))}
      </ul>
      <ErrorText error={patch.error || recordSale.error || reverse.error || addNote.error} />
      <div className="flex justify-end border-t border-slate-100 pt-3">
        <Button variant="danger" size="sm" onClick={() => confirm("Delete this opportunity?") && del.mutate()}>Delete opportunity</Button>
      </div>
    </div>
  );
}

export default function Pipeline() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [newPerson, setNewPerson] = useState<Person | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const openId = params.get("opportunity") ? Number(params.get("opportunity")) : null;
  const stages = useQuery({ queryKey: ["stages"], queryFn: () => api<Page<Stage>>("/crm/stages?limit=50") });
  const opps = useQuery({ queryKey: ["opps", mine, q], queryFn: () => api<Page<Opportunity>>(`/crm/opportunities?mine=${mine}${q ? `&q=${encodeURIComponent(q)}` : ""}`) });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor));

  const move = useMutation({
    mutationFn: ({ id, stage_id }: { id: number; stage_id: number }) => api(`/crm/opportunities/${id}/move`, { body: { stage_id, position: 0 } }),
    onMutate: async ({ id, stage_id }) => {
      // Optimistic move so the card lands instantly
      const key = ["opps", mine, q];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Page<Opportunity>>(key);
      if (prev) qc.setQueryData(key, { ...prev, items: prev.items.map((o) => (o.id === id ? { ...o, stage_id } : o)) });
      return { prev, key };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(ctx.key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: ["opps"] }),
  });
  const create = useMutation({
    mutationFn: () => api("/crm/opportunities", { body: { person_id: newPerson!.id, stage_id: stages.data!.items[0].id, title: newTitle } }),
    onSuccess: () => { setAdding(false); setNewPerson(null); setNewTitle(""); qc.invalidateQueries({ queryKey: ["opps"] }); },
  });
  const renewals = useMutation({ mutationFn: () => api<{ created: number }>("/crm/renewals/run", { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["opps"] }) });

  function onDragEnd(e: DragEndEvent) {
    if (!e.over) return;
    const stageId = Number(String(e.over.id).replace("stage-", ""));
    const o = opps.data?.items.find((x) => x.id === e.active.id);
    if (o && o.stage_id !== stageId) move.mutate({ id: o.id, stage_id: stageId });
  }

  return (
    <div>
      <PageHeader
        title="Pipeline"
        subtitle="Drag cards between stages. Selling a deal moves it to the won stage."
        actions={
          <>
            <Button variant="secondary" onClick={() => renewals.mutate()} disabled={renewals.isPending}>
              <RefreshCw size={16} aria-hidden="true" /> Find renewals
            </Button>
            <Button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Opportunity</Button>
          </>
        }
      />
      {renewals.data && <p className="mb-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-strong" role="status">{renewals.data.created} renewal opportunities added.</p>}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input placeholder="Filter by name" aria-label="Filter opportunities" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <label className="inline-flex items-center gap-2 text-sm text-slate-800">
          <input type="checkbox" className="h-4 w-4 accent-[#0f9d8a]" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine
        </label>
      </div>
      <ErrorText error={move.error} />
      {stages.isLoading || opps.isLoading ? (
        <Spinner />
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4">
            {stages.data?.items.map((s) => (
              <Column key={s.id} stage={s} items={opps.data?.items.filter((o) => o.stage_id === s.id) ?? []} onOpen={(o) => setParams({ opportunity: String(o.id) })} />
            ))}
          </div>
        </DndContext>
      )}
      <Modal open={!!openId} onClose={() => setParams({})} title="Opportunity" wide>
        {openId && stages.data && <OpportunityPanel id={openId} stages={stages.data.items} onClose={() => setParams({})} />}
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="New opportunity">
        <div className="space-y-3">
          <PersonPicker value={newPerson} onChange={setNewPerson} />
          <p className="text-xs text-slate-600">Not in the CRM yet? <Link to="/crm/people" className="font-medium text-accent-strong hover:underline">Add the person first.</Link></p>
          <Input label="Title" placeholder="Wants a RAV4 lease" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          <ErrorText error={create.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button disabled={!newPerson || create.isPending} onClick={() => create.mutate()}>Create</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
