import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge, Button, Empty, ErrorText, Input, Modal, PageHeader, Select, Spinner } from "../components/ui";
import { CrmBar } from "../components/SectionNav";
import { api, downloadFile, upload, type Page } from "../lib/api";
import { date, fullName } from "../lib/format";
import type { Person, Stage } from "../lib/types";

export default function People() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [showDead, setShowDead] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", phone: "", source: "" });
  const [selected, setSelected] = useState<number[]>([]);
  const [importStage, setImportStage] = useState("");
  const [importResult, setImportResult] = useState<string>("");

  const qs = new URLSearchParams({ limit: "200", ...(q ? { q } : {}), ...(showDead ? {} : { is_dead: "false" }) }).toString();
  const list = useQuery({ queryKey: ["people", qs], queryFn: () => api<Page<Person>>(`/crm/people?${qs}`) });
  const stages = useQuery({ queryKey: ["stages"], queryFn: () => api<Page<Stage>>("/crm/stages?limit=50") });

  const create = useMutation({
    mutationFn: () => api<Person>("/crm/people", { body: form }),
    onSuccess: (p) => navigate(`/crm/people/${p.id}`),
  });
  const markDead = useMutation({
    mutationFn: () => api("/crm/people/bulk_mark_dead", { body: { ids: selected } }),
    onSuccess: () => { setSelected([]); qc.invalidateQueries({ queryKey: ["people"] }); },
  });
  const doImport = useMutation({
    mutationFn: (file: File) => upload<{ created: number; skipped: number }>(`/crm/imports/commit${importStage ? `?stage_id=${importStage}` : ""}`, file),
    onSuccess: (r) => { setImportResult(`Imported ${r.created}, skipped ${r.skipped} duplicates or blank rows.`); qc.invalidateQueries({ queryKey: ["people"] }); },
  });

  return (
    <div>
      <CrmBar />
      <PageHeader
        title="People"
        subtitle="Leads and customers. Open someone to see quotes, vehicles and the full timeline."
        actions={
          <>
            <Button variant="secondary" onClick={() => downloadFile("/crm/people/export.csv", "people.csv")}><Download size={16} aria-hidden="true" /> Export</Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload size={16} aria-hidden="true" /> Import CSV</Button>
            <Button onClick={() => { create.reset(); setAdding(true); }}><Plus size={16} aria-hidden="true" /> Person</Button>
          </>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-label="CSV file to import"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport.mutate(f); e.target.value = ""; }}
      />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Input placeholder="Search name, email, phone" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <label className="inline-flex items-center gap-2 pb-2 text-sm text-fg">
          <input type="checkbox" className="h-4 w-4 accent-accent" checked={showDead} onChange={(e) => setShowDead(e.target.checked)} /> Show dead leads
        </label>
        <Select aria-label="Pipeline stage for imported people" value={importStage} onChange={(e) => setImportStage(e.target.value)} className="max-w-56">
          <option value="">Import without opportunities</option>
          {stages.data?.items.filter((s) => s.kind === "open").map((s) => <option key={s.id} value={s.id}>Import into {s.name}</option>)}
        </Select>
        {selected.length > 0 && <Button variant="danger" size="sm" onClick={() => markDead.mutate()}>Mark {selected.length} dead</Button>}
      </div>
      <p className="mb-3 text-xs text-muted">CSV columns: first_name, last_name, email, phone, address, city, state, zipcode, source, notes. A single name column also works.</p>
      {importResult && <p className="mb-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-fg" role="status">{importResult}</p>}
      <ErrorText error={list.error || doImport.error || markDead.error} />
      {list.isLoading ? (
        <Spinner />
      ) : !list.data?.items.length ? (
        <Empty title="No people found" />
      ) : (
        <div className="relative overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="w-8 px-3 py-2"><span className="sr-only">Select</span></th>
                <th scope="col" className="px-3 py-2 font-medium">Name</th>
                <th scope="col" className="px-3 py-2 font-medium">Phone</th>
                <th scope="col" className="px-3 py-2 font-medium">Email</th>
                <th scope="col" className="px-3 py-2 font-medium">Source</th>
                <th scope="col" className="px-3 py-2 font-medium">Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.items.map((p) => (
                <tr key={p.id} className="hover:bg-surface-2">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${fullName(p)}`}
                      className="h-4 w-4 accent-accent"
                      checked={selected.includes(p.id)}
                      onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Link to={`/crm/people/${p.id}`} className="font-medium text-accent-fg hover:underline">{fullName(p)}</Link>{" "}
                    {p.is_dead && <Badge tone="red">Dead</Badge>}
                  </td>
                  <td className="px-3 py-2">{p.phone}</td>
                  <td className="px-3 py-2">{p.email}</td>
                  <td className="px-3 py-2">{p.source}</td>
                  <td className="px-3 py-2 text-fg-2">{date(p.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add person">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="grid grid-cols-2 gap-3">
          <Input label="First name" required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          <Input label="Last name" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          <Input label="Phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label="Lead source" className="col-span-2" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
          <div className="col-span-2"><ErrorText error={create.error} /></div>
          <div className="col-span-2 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>Add</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
