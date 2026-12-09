import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type Announcements, type DragEndEvent, type DragStartEvent, type KeyboardCoordinateGetter } from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GripVertical, Phone, Plus, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PersonPicker } from "../components/PersonPicker";
import { CrmBar } from "../components/SectionNav";
import { Badge, Button, ErrorText, Input, Modal, Select, Spinner, Textarea, cx, fieldBase } from "../components/ui";
import { api, type Page } from "../lib/api";
import { date, dateTime, money, money0, phone, shortDate } from "../lib/format";
import type { Opportunity, Person, Quote, Stage } from "../lib/types";

type FollowUp = NonNullable<Opportunity["follow_up"]>;
const FOLLOW_UP: Record<FollowUp, { label: string; bar: string; badge?: "red" | "amber" | "slate" }> = {
  on_track: { label: "On track", bar: "border-l-ok-strong" },
  due_soon: { label: "Due today", bar: "border-l-warn-strong", badge: "amber" },
  overdue: { label: "Overdue", bar: "border-l-bad-strong", badge: "red" },
  stale: { label: "Needs a touch", bar: "border-l-faint", badge: "slate" },
  closed: { label: "Closed", bar: "border-l-line-strong" },
};
const LEGEND: FollowUp[] = ["on_track", "due_soon", "overdue", "stale"];

type User = { id: number; email: string; full_name: string };

/** Arrow keys jump a card one whole column left or right while dragging with the keyboard */
const columnJump: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const dir = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
  const rect = context.collisionRect;
  if (!dir || !rect) return undefined;
  event.preventDefault();
  const mid = rect.left + rect.width / 2;
  const cols = [...context.droppableRects.values()].filter(Boolean).sort((a, b) => a.left - b.left);
  const target = dir > 0 ? cols.find((r) => r.left + r.width / 2 > mid + 10) : [...cols].reverse().find((r) => r.left + r.width / 2 < mid - 10);
  if (!target) return currentCoordinates;
  return { x: currentCoordinates.x + (target.left + target.width / 2 - mid), y: currentCoordinates.y };
};

function CardBody({ o }: { o: Opportunity }) {
  const fu = FOLLOW_UP[o.follow_up ?? "on_track"];
  return (
    <>
      <p className="truncate text-sm font-semibold text-fg" title={o.person_name}>{o.person_name}</p>
      <p className={cx("mt-0.5 line-clamp-2 text-sm", o.vehicle ? "font-medium text-accent-fg" : "italic text-muted")}>{o.vehicle || "No vehicle yet"}</p>
      {(fu.badge || o.is_renewal || o.sold_on) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {fu.badge && <Badge tone={fu.badge}>{fu.label}</Badge>}
          {o.is_renewal && <Badge tone="amber">Renewal</Badge>}
          {o.sold_on && <Badge tone="green">Sold {shortDate(o.sold_on)}</Badge>}
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span className="num truncate">{o.person_phone ? phone(o.person_phone) : ""}</span>
        <span className="shrink-0" title="Date added"><span className="sr-only">Added </span>{shortDate(o.created_at)}</span>
      </div>
    </>
  );
}

function BoardCard({ o, onOpen }: { o: Opportunity; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: o.id });
  const fu = FOLLOW_UP[o.follow_up ?? "on_track"];
  return (
    <div
      ref={setNodeRef}
      onPointerDown={listeners?.onPointerDown as React.PointerEventHandler<HTMLDivElement> | undefined}
      className={cx(
        "group relative touch-manipulation rounded-lg border border-l-4 border-line bg-surface shadow-card transition-shadow hover:shadow-pop",
        fu.bar,
        isDragging && "opacity-40",
      )}
    >
      <button type="button" onClick={onOpen} className="block w-full rounded-lg py-2.5 pl-3 pr-8 text-left">
        <CardBody o={o} />
        {!fu.badge && <span className="sr-only">{fu.label}</span>}
      </button>
      <button
        type="button"
        {...attributes}
        onKeyDown={listeners?.onKeyDown as React.KeyboardEventHandler<HTMLButtonElement> | undefined}
        aria-label={`Move ${o.person_name} to another stage`}
        className="absolute right-1 top-1.5 grid h-7 w-7 cursor-grab place-items-center rounded-md text-faint opacity-60 hover:bg-surface-3 hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
      >
        <GripVertical size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function Column({ stage, items, onOpen }: { stage: Stage; items: Opportunity[]; onOpen: (o: Opportunity) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage-${stage.id}` });
  const won = stage.kind === "won" ? items.reduce((s, o) => s + o.front_profit + o.broker_fee, 0) : 0;
  return (
    <section ref={setNodeRef} aria-label={`${stage.name}, ${items.length}`} className={cx("flex min-w-[15rem] max-w-[22rem] flex-1 flex-col rounded-xl p-1.5 transition-colors", isOver ? "bg-accent-soft ring-2 ring-accent" : "bg-surface-3/70")}>
      <header className="flex items-center gap-2 px-1.5 pb-2 pt-1">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: stage.color }} aria-hidden="true" />
        <h2 className="text-sm font-bold text-fg">{stage.name}</h2>
        <span className="num rounded-full bg-surface px-2 text-xs font-semibold text-fg-2">{items.length}</span>
        {won > 0 && <span className="num ml-auto text-xs font-semibold text-ok">{money0(won)}</span>}
      </header>
      <div className="flex min-h-24 flex-col gap-2">
        {items.map((o) => <BoardCard key={o.id} o={o} onOpen={() => onOpen(o)} />)}
        {!items.length && <p className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted">Drop a lead here</p>}
      </div>
    </section>
  );
}

function OpportunityPanel({ id, stages, onClose }: { id: number; stages: Stage[]; onClose: () => void }) {
  const qc = useQueryClient();
  const opp = useQuery({ queryKey: ["opp", id], queryFn: () => api<Opportunity & { quotes: Quote[]; activities: any[]; notes: string; person_phone?: string }>(`/crm/opportunities/${id}`) });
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
        <Link to={`/crm/people/${o.person_id}`} className="font-semibold text-accent-fg hover:underline">Open {o.person_name}</Link>
        <Link to="/calculate" className="text-sm font-semibold text-accent-fg hover:underline">New quote</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Stage" value={o.stage_id} onChange={(e) => patch.mutate({ stage_id: Number(e.target.value) })}>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input label="Vehicle of interest" defaultValue={o.title} placeholder="2026 Toyota RAV4 XLE" onBlur={(e) => e.target.value !== o.title && patch.mutate({ title: e.target.value })} />
      </div>
      {o.quotes.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Quotes</p>
          <ul className="space-y-1 text-sm">
            {o.quotes.map((q) => (
              <li key={q.id}><Link to={`/quotes/${q.id}`} className="text-accent-fg hover:underline">#{q.id} {q.title}</Link> {q.selected && <span className="num text-fg-2">{money(q.selected.monthly_payment)}/mo</span>}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="rounded-xl border border-line p-3">
        {o.sold_on ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">Sold {date(o.sold_on)}, {o.deal_type}{o.lender ? ` with ${o.lender}` : ""}. Profit {money(o.front_profit + o.broker_fee)}</p>
            <Button size="sm" variant="danger" onClick={() => confirm("Reverse this sale?") && reverse.mutate()}>Reverse sale</Button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); recordSale.mutate(); }} className="grid grid-cols-2 gap-3">
            <p className="col-span-2 text-sm font-semibold text-fg">Record sale</p>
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
          <li key={a.id} className="border-l-2 border-line pl-3 text-sm">
            <p className="whitespace-pre-wrap text-fg">{a.body}</p>
            <p className="text-xs text-muted">{a.kind}{a.due_at ? `, due ${dateTime(a.due_at)}` : ""}, {dateTime(a.created_at)}</p>
          </li>
        ))}
      </ul>
      <ErrorText error={patch.error || recordSale.error || reverse.error || addNote.error} />
      <div className="flex justify-end border-t border-line pt-3">
        <Button variant="danger" size="sm" onClick={() => confirm("Delete this opportunity?") && del.mutate()}>Delete opportunity</Button>
      </div>
    </div>
  );
}

export default function Pipeline() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [owner, setOwner] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [newPerson, setNewPerson] = useState<Person | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [mobileStage, setMobileStage] = useState<number | null>(null);
  const [dragging, setDragging] = useState<Opportunity | null>(null);
  const [showLost, setShowLost] = useState(false);
  const openId = params.get("opportunity") ? Number(params.get("opportunity")) : null;
  const stages = useQuery({ queryKey: ["stages"], queryFn: () => api<Page<Stage>>("/crm/stages?limit=50") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/account/users") });
  const key = ["opps", owner, q];
  const opps = useQuery({ queryKey: key, queryFn: () => api<Page<Opportunity>>(`/crm/opportunities?${owner ? `assigned_user_id=${owner}&` : ""}${q ? `q=${encodeURIComponent(q)}` : ""}`) });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: columnJump }));
  const stageName = (id: string | number | undefined) => stages.data?.items.find((s) => `stage-${s.id}` === String(id))?.name ?? "a stage";
  const leadName = (id: string | number) => opps.data?.items.find((o) => o.id === id)?.person_name ?? "Lead";
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${leadName(active.id)}. Use the left and right arrow keys to choose a stage, space to drop, escape to cancel.`,
    onDragOver: ({ active, over }) => (over ? `${leadName(active.id)} is over ${stageName(over.id)}.` : `${leadName(active.id)} is not over a stage.`),
    onDragEnd: ({ active, over }) => (over ? `${leadName(active.id)} moved to ${stageName(over.id)}.` : `${leadName(active.id)} was dropped back where it was.`),
    onDragCancel: ({ active }) => `Move cancelled. ${leadName(active.id)} stayed where it was.`,
  };

  const move = useMutation({
    mutationFn: ({ id, stage_id }: { id: number; stage_id: number }) => api(`/crm/opportunities/${id}/move`, { body: { stage_id, position: 0 } }),
    onMutate: async ({ id, stage_id }) => {
      // Optimistic move so the card lands instantly
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Page<Opportunity>>(key);
      if (prev) qc.setQueryData(key, { ...prev, items: prev.items.map((o) => (o.id === id ? { ...o, stage_id } : o)) });
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: ["opps"] }),
  });
  const create = useMutation({
    mutationFn: () => api("/crm/opportunities", { body: { person_id: newPerson!.id, stage_id: stages.data!.items[0].id, title: newTitle } }),
    onSuccess: () => { setAdding(false); setNewPerson(null); setNewTitle(""); qc.invalidateQueries({ queryKey: ["opps"] }); },
  });
  const renewals = useMutation({ mutationFn: () => api<{ created: number }>("/crm/renewals/run", { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["opps"] }) });

  const byStage = useMemo(() => {
    const m = new Map<number, Opportunity[]>();
    for (const o of opps.data?.items ?? []) m.set(o.stage_id, [...(m.get(o.stage_id) ?? []), o]);
    return m;
  }, [opps.data]);
  const openStageIds = new Set((stages.data?.items ?? []).filter((s) => s.kind === "open").map((s) => s.id));
  const active = (opps.data?.items ?? []).filter((o) => openStageIds.has(o.stage_id)).length;
  const counts = LEGEND.map((k) => [k, (opps.data?.items ?? []).filter((o) => o.follow_up === k).length] as const);
  const currentMobile = mobileStage ?? stages.data?.items[0]?.id ?? null;

  function onDragStart(e: DragStartEvent) {
    setDragging(opps.data?.items.find((x) => x.id === e.active.id) ?? null);
  }
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    if (!e.over) return;
    const stageId = Number(String(e.over.id).replace("stage-", ""));
    const o = opps.data?.items.find((x) => x.id === e.active.id);
    if (o && o.stage_id !== stageId) move.mutate({ id: o.id, stage_id: stageId });
  }

  return (
    <div>
      <h1 className="sr-only">Pipeline</h1>
      <CrmBar
        extraTitle={
          <select aria-label="Show leads assigned to" value={owner} onChange={(e) => setOwner(e.target.value)} className={cx(fieldBase, "h-9 w-40 cursor-pointer text-sm")}>
            <option value="">Everyone</option>
            {users.data?.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
          </select>
        }
        below={
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-2">
            <label className="order-last ml-auto hidden cursor-pointer items-center gap-1.5 font-semibold md:inline-flex">
              <input type="checkbox" className="h-4 w-4 accent-accent-strong" checked={showLost} onChange={(e) => setShowLost(e.target.checked)} /> Show lost leads
            </label>
            <span className="font-semibold text-muted">Follow up</span>
            {counts.map(([k, n]) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className={cx("h-3 w-1 rounded-full", { on_track: "bg-ok-strong", due_soon: "bg-warn-strong", overdue: "bg-bad-strong", stale: "bg-faint", closed: "bg-line-strong" }[k])} aria-hidden="true" />
                {FOLLOW_UP[k].label} <span className="num text-muted">{n}</span>
              </span>
            ))}
          </div>
        }
      >
        <span className="num rounded-full bg-surface-3 px-2.5 py-1 text-xs font-semibold text-fg-2">{active} active</span>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input aria-label="Search leads" placeholder="Search leads" value={q} onChange={(e) => setQ(e.target.value)} className={cx(fieldBase, "h-9 w-44 pl-9 sm:w-56")} />
        </div>
        <Button variant="ghost" onClick={() => renewals.mutate()} disabled={renewals.isPending} title="Open leads for customers whose lease ends soon">
          <RefreshCw size={16} aria-hidden="true" /> Renewals
        </Button>
        <Button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> New lead</Button>
      </CrmBar>

      {renewals.data && <p className="mb-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-fg" role="status">{renewals.data.created} renewal leads added.</p>}
      <ErrorText error={move.error} />

      {stages.isLoading || opps.isLoading ? (
        <Spinner />
      ) : (
        <>
          {/* Phones and small tablets: one stage at a time */}
          <div className="md:hidden">
            <label className="mb-1 block text-xs font-semibold text-fg-2" htmlFor="stage-pick">Stage</label>
            <select id="stage-pick" value={currentMobile ?? ""} onChange={(e) => setMobileStage(Number(e.target.value))} className={cx(fieldBase, "mb-3 cursor-pointer")}>
              {stages.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name} ({byStage.get(s.id)?.length ?? 0})</option>)}
            </select>
            <ul className="space-y-2">
              {(byStage.get(currentMobile ?? -1) ?? []).map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => setParams({ opportunity: String(o.id) })}
                    className={cx("block w-full rounded-lg border border-l-4 border-line bg-surface px-3 py-2.5 text-left shadow-card", FOLLOW_UP[o.follow_up ?? "on_track"].bar)}
                  >
                    <CardBody o={o} />
                  </button>
                  {o.person_phone && (
                    <a href={`tel:${o.person_phone}`} className="mt-1 inline-flex items-center gap-1 px-1 text-xs font-semibold text-accent-fg"><Phone size={12} aria-hidden="true" /> Call {o.person_name.split(" ")[0]}</a>
                  )}
                </li>
              ))}
              {!(byStage.get(currentMobile ?? -1) ?? []).length && <li className="rounded-lg border border-dashed border-line-strong px-3 py-8 text-center text-sm text-muted">No leads in this stage.</li>}
            </ul>
          </div>

          {/* Desktop board */}
          <DndContext sensors={sensors} accessibility={{ announcements }} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <div className="scroll-thin hidden gap-3 overflow-x-auto pb-4 md:flex">
              {stages.data?.items.filter((s) => showLost || s.kind !== "lost").map((s) => (
                <Column key={s.id} stage={s} items={byStage.get(s.id) ?? []} onOpen={(o) => setParams({ opportunity: String(o.id) })} />
              ))}
            </div>
            <DragOverlay dropAnimation={null}>
              {dragging && (
                <div className={cx("w-64 rotate-1 rounded-lg border border-l-4 border-line bg-surface py-2.5 pl-3 pr-8 shadow-pop", FOLLOW_UP[dragging.follow_up ?? "on_track"].bar)}>
                  <CardBody o={dragging} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </>
      )}

      <Modal open={!!openId} onClose={() => setParams({})} title="Lead" wide>
        {openId && stages.data && <OpportunityPanel id={openId} stages={stages.data.items} onClose={() => setParams({})} />}
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="New lead">
        <div className="space-y-3">
          <PersonPicker value={newPerson} onChange={setNewPerson} />
          <p className="text-xs text-muted">Not in the CRM yet? <Link to="/crm/people" className="font-semibold text-accent-fg hover:underline">Add the person first.</Link></p>
          <Input label="Vehicle of interest" placeholder="2026 Toyota RAV4 XLE" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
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
