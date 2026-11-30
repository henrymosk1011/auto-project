import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Badge, Button, Card, Checkbox, Empty, ErrorText, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea } from "../components/ui";
import { api, type Page } from "../lib/api";
import { date, dateTime, fullName, money, vehicleName } from "../lib/format";
import type { Person, Quote, Stage } from "../lib/types";

type Detail = {
  person: Person & Record<string, any>;
  vehicles: any[];
  opportunities: any[];
  activities: any[];
  quotes: Quote[];
  household: { id: number; name: string; members: { id: number; name: string }[] } | null;
};

const KINDS = ["note", "call", "text", "email", "task"] as const;

export default function PersonDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const d = useQuery({ queryKey: ["person-detail", id], queryFn: () => api<Detail>(`/crm/people/${id}/detail`) });
  const stages = useQuery({ queryKey: ["stages"], queryFn: () => api<Page<Stage>>("/crm/stages?limit=50") });
  const households = useQuery({ queryKey: ["households"], queryFn: () => api<Page<{ id: number; name: string }>>("/crm/households?limit=500") });
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("note");
  const [body, setBody] = useState("");
  const [due, setDue] = useState("");
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [veh, setVeh] = useState<Record<string, string>>({ status: "owned", make: "", model: "", model_year: "", lease_end_date: "", deal_type: "", lender: "" });
  const [newHousehold, setNewHousehold] = useState("");

  useEffect(() => { if (d.data) setForm({ ...d.data.person }); }, [d.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["person-detail", id] });

  const save = useMutation({
    mutationFn: () => {
      const { first_name, last_name, email, phone, address, city, state, zipcode, source, notes, is_dead, household_id } = form!;
      return api(`/crm/people/${id}`, { method: "PATCH", body: { first_name, last_name, email, phone, address, city, state, zipcode, source, notes, is_dead, household_id: household_id || null } });
    },
    onSuccess: refresh,
  });
  const addActivity = useMutation({
    mutationFn: () => api("/crm/activities", { body: { person_id: Number(id), kind, body, due_at: kind === "task" && due ? new Date(due).toISOString() : null } }),
    onSuccess: () => { setBody(""); setDue(""); refresh(); },
  });
  const toggleTask = useMutation({ mutationFn: (a: any) => api(`/crm/activities/${a.id}`, { method: "PATCH", body: { completed: !a.completed_at } }), onSuccess: refresh });
  const openOpp = useMutation({
    mutationFn: () => api<{ id: number }>("/crm/opportunities", { body: { person_id: Number(id), stage_id: stages.data!.items[0].id, title: "" } }),
    onSuccess: (o) => navigate(`/crm/pipeline?opportunity=${o.id}`),
  });
  const addVehicle = useMutation({
    mutationFn: () =>
      api("/crm/vehicles", {
        body: { person_id: Number(id), ...veh, model_year: veh.model_year ? Number(veh.model_year) : null, lease_end_date: veh.lease_end_date || null },
      }),
    onSuccess: () => { setVehicleOpen(false); refresh(); },
  });
  const createHousehold = useMutation({
    mutationFn: async () => {
      const h = await api<{ id: number }>("/crm/households", { body: { name: newHousehold } });
      await api(`/crm/households/${h.id}/add_members`, { body: { person_ids: [Number(id)] } });
    },
    onSuccess: () => { setNewHousehold(""); qc.invalidateQueries({ queryKey: ["households"] }); refresh(); },
  });
  const remove = useMutation({ mutationFn: () => api(`/crm/people/${id}`, { method: "DELETE" }), onSuccess: () => navigate("/crm/people") });

  if (d.isLoading || !form) return <Spinner />;
  if (!d.data) return <ErrorText error={d.error} />;
  const p = d.data.person;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div>
      <PageHeader
        title={fullName(p)}
        subtitle={[p.phone, p.email, p.source && `Source: ${p.source}`].filter(Boolean).join(", ")}
        actions={
          <>
            {p.is_dead && <Badge tone="red">Dead lead</Badge>}
            <Link to="/calculate" className="inline-flex items-center rounded-lg px-3.5 py-2 text-sm font-medium text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">New quote</Link>
            <Button onClick={() => openOpp.mutate()} disabled={!stages.data}><Plus size={16} aria-hidden="true" /> Opportunity</Button>
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Timeline">
            <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) addActivity.mutate(); }} className="mb-4 space-y-2">
              <Tabs value={kind} onChange={setKind} tabs={KINDS.map((k) => ({ id: k, label: k[0].toUpperCase() + k.slice(1) }))} />
              <Textarea aria-label={`${kind} text`} rows={2} placeholder={kind === "task" ? "What needs to happen?" : `Log a ${kind}`} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex flex-wrap items-end justify-end gap-2">
                {kind === "task" && <Input label="Due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}
                <Button type="submit" disabled={!body.trim() || addActivity.isPending}>Add</Button>
              </div>
              <ErrorText error={addActivity.error} />
            </form>
            {d.data.activities.length ? (
              <ul className="space-y-3">
                {d.data.activities.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    {a.kind === "task" ? (
                      <button type="button" onClick={() => toggleTask.mutate(a)} aria-label={a.completed_at ? "Mark task not done" : "Mark task done"} className="mt-0.5 text-accent-strong">
                        {a.completed_at ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
                      </button>
                    ) : (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className={`whitespace-pre-wrap text-sm text-slate-900 ${a.completed_at ? "line-through decoration-slate-400" : ""}`}>{a.body}</p>
                      <p className="text-xs text-slate-600">
                        {a.kind}, {dateTime(a.created_at)}{a.due_at ? `, due ${dateTime(a.due_at)}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing logged yet" />
            )}
          </Card>
          <Card title="Quotes">
            {d.data.quotes.length ? (
              <ul className="divide-y divide-slate-100">
                {d.data.quotes.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link to={`/quotes/${q.id}`} className="font-medium text-accent-strong hover:underline">#{q.id} {q.title}</Link>
                    <span className="num text-slate-700">{q.selected ? `${money(q.selected.monthly_payment)}/mo, ${q.selected.lender_name}` : "No option chosen"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No quotes for this person" />
            )}
          </Card>
          <Card title="Opportunities">
            {d.data.opportunities.length ? (
              <ul className="divide-y divide-slate-100">
                {d.data.opportunities.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link to={`/crm/pipeline?opportunity=${o.id}`} className="font-medium text-accent-strong hover:underline">{o.title || "Opportunity"}</Link>
                    <span className="text-slate-700">{stages.data?.items.find((s) => s.id === o.stage_id)?.name}{o.sold_on ? `, sold ${date(o.sold_on)}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No opportunities" />
            )}
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Details">
            <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid grid-cols-2 gap-3">
              <Input label="First name" required value={form.first_name ?? ""} onChange={set("first_name")} />
              <Input label="Last name" value={form.last_name ?? ""} onChange={set("last_name")} />
              <Input label="Phone" type="tel" value={form.phone ?? ""} onChange={set("phone")} />
              <Input label="Email" type="email" value={form.email ?? ""} onChange={set("email")} />
              <Input label="Address" className="col-span-2" value={form.address ?? ""} onChange={set("address")} />
              <Input label="City" value={form.city ?? ""} onChange={set("city")} />
              <div className="grid grid-cols-2 gap-2">
                <Input label="State" maxLength={2} value={form.state ?? ""} onChange={set("state")} />
                <Input label="ZIP" value={form.zipcode ?? ""} onChange={set("zipcode")} />
              </div>
              <Input label="Source" className="col-span-2" value={form.source ?? ""} onChange={set("source")} />
              <Select label="Household" className="col-span-2" value={form.household_id ?? ""} onChange={set("household_id")}>
                <option value="">None</option>
                {households.data?.items.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </Select>
              <Textarea label="Notes" className="col-span-2" rows={3} value={form.notes ?? ""} onChange={set("notes")} />
              <div className="col-span-2"><Checkbox label="Dead lead" checked={!!form.is_dead} onChange={(c) => setForm({ ...form, is_dead: c })} /></div>
              <div className="col-span-2"><ErrorText error={save.error} /></div>
              <div className="col-span-2 flex justify-between">
                <Button variant="danger" size="sm" onClick={() => confirm("Delete this person and their history?") && remove.mutate()}>Delete</Button>
                <Button type="submit" disabled={save.isPending}>{save.isSuccess && !save.isPending ? "Saved" : "Save"}</Button>
              </div>
            </form>
          </Card>
          <Card title="Household">
            {d.data.household ? (
              <div className="text-sm">
                <p className="font-medium">{d.data.household.name}</p>
                <ul className="mt-1 space-y-0.5">
                  {d.data.household.members.map((m) => <li key={m.id}><Link to={`/crm/people/${m.id}`} className="text-accent-strong hover:underline">{m.name}</Link></li>)}
                </ul>
              </div>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); if (newHousehold.trim()) createHousehold.mutate(); }} className="flex items-end gap-2">
                <Input label="New household" placeholder="Lopez family" value={newHousehold} onChange={(e) => setNewHousehold(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={!newHousehold.trim()}>Create</Button>
              </form>
            )}
          </Card>
          <Card title="Vehicles" actions={<Button size="sm" variant="secondary" onClick={() => setVehicleOpen(true)}><Plus size={14} aria-hidden="true" /> Vehicle</Button>}>
            {d.data.vehicles.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.data.vehicles.map((v) => (
                  <li key={v.id} className="py-2">
                    <p className="font-medium text-slate-900">{vehicleName(v)}</p>
                    <p className="text-xs text-slate-600">
                      {v.status}{v.deal_type ? `, ${v.deal_type}` : ""}{v.lender ? ` with ${v.lender}` : ""}{v.lease_end_date ? `, lease ends ${date(v.lease_end_date)}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No vehicles">Add what they drive now to catch renewals.</Empty>
            )}
          </Card>
        </div>
      </div>
      <Modal open={vehicleOpen} onClose={() => setVehicleOpen(false)} title="Add vehicle">
        <form onSubmit={(e) => { e.preventDefault(); addVehicle.mutate(); }} className="grid grid-cols-2 gap-3">
          <Select label="Status" value={veh.status} onChange={(e) => setVeh({ ...veh, status: e.target.value })}>
            <option value="owned">Currently drives</option><option value="interested">Interested in</option><option value="purchased">Bought through us</option>
          </Select>
          <Input label="Year" type="number" value={veh.model_year} onChange={(e) => setVeh({ ...veh, model_year: e.target.value })} />
          <Input label="Make" required value={veh.make} onChange={(e) => setVeh({ ...veh, make: e.target.value })} />
          <Input label="Model" value={veh.model} onChange={(e) => setVeh({ ...veh, model: e.target.value })} />
          <Select label="Deal type" value={veh.deal_type} onChange={(e) => setVeh({ ...veh, deal_type: e.target.value })}>
            <option value="">Unknown</option><option value="lease">Lease</option><option value="finance">Finance</option><option value="cash">Cash</option>
          </Select>
          <Input label="Lender" value={veh.lender} onChange={(e) => setVeh({ ...veh, lender: e.target.value })} />
          <Input label="Lease end date" type="date" className="col-span-2" value={veh.lease_end_date} onChange={(e) => setVeh({ ...veh, lease_end_date: e.target.value })} />
          <div className="col-span-2"><ErrorText error={addVehicle.error} /></div>
          <div className="col-span-2 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVehicleOpen(false)}>Cancel</Button>
            <Button type="submit">Add</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
