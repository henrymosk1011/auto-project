// Generic list, create, edit and delete screen driven by a field config.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, type Page } from "../lib/api";
import { Button, Checkbox, Empty, ErrorText, Input, Modal, Select, Spinner, Textarea } from "./ui";

export type FieldDef = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "checkbox" | "select" | "textarea";
  options?: { value: string | number; label: string }[];
  required?: boolean;
  step?: string;
  nullable?: boolean; // empty input is sent as null
  hint?: string;
};

export type ColumnDef<T> = { label: string; render: (row: T) => ReactNode; className?: string };

type Props<T> = {
  endpoint: string;
  queryKey: string;
  fields: FieldDef[];
  columns: ColumnDef<T>[];
  defaults?: Record<string, unknown>;
  canWrite?: boolean;
  params?: Record<string, string>;
  toolbar?: ReactNode;
  emptyText?: string;
  itemLabel: string;
};

function toPayload(fields: FieldDef[], values: Record<string, any>) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    let v = values[f.name];
    if (f.type === "number" || (f.type === "select" && typeof f.options?.[0]?.value === "number")) {
      v = v === "" || v === undefined || v === null ? null : Number(v);
    } else if (f.type === "checkbox") {
      v = !!v;
    } else if ((v === "" || v === undefined) && (f.nullable || f.type === "date")) {
      v = null;
    }
    if (v === null && !f.nullable && f.type !== "date" && f.type !== "number" && f.type !== "select") continue;
    out[f.name] = v;
  }
  return out;
}

export function CrudPage<T extends { id: number }>({ endpoint, queryKey, fields, columns, defaults = {}, canWrite = true, params = {}, toolbar, emptyText, itemLabel }: Props<T>) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const qs = new URLSearchParams({ limit: "500", ...params, ...(q ? { q } : {}) }).toString();
  const list = useQuery({ queryKey: [queryKey, qs], queryFn: () => api<Page<T>>(`${endpoint}?${qs}`) });

  const save = useMutation({
    mutationFn: (values: Record<string, any>) => {
      const body = toPayload(fields, values);
      return values.id ? api(`${endpoint}/${values.id}`, { method: "PATCH", body }) : api(endpoint, { method: "POST", body });
    },
    onSuccess: () => {
      setEditing(null);
      qc.invalidateQueries({ queryKey: [queryKey] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`${endpoint}/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [queryKey] }),
  });

  const set = (name: string, v: unknown) => setEditing((e) => ({ ...(e ?? {}), [name]: v }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input placeholder={`Search ${itemLabel}s`} aria-label={`Search ${itemLabel}s`} value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <div className="ml-auto flex flex-wrap gap-2">
          {toolbar}
          {canWrite && (
            <Button onClick={() => { save.reset(); setEditing({ ...defaults }); }}>
              <Plus size={16} aria-hidden="true" /> Add {itemLabel}
            </Button>
          )}
        </div>
      </div>
      <ErrorText error={list.error || remove.error} />
      {list.isLoading ? (
        <Spinner />
      ) : !list.data?.items.length ? (
        <Empty title={emptyText ?? `No ${itemLabel}s yet`} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
              <tr>
                {columns.map((c) => (
                  <th key={c.label} scope="col" className={`px-3 py-2 font-medium ${c.className ?? ""}`}>{c.label}</th>
                ))}
                {canWrite && <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.data.items.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  {columns.map((c) => (
                    <td key={c.label} className={`px-3 py-2 text-slate-800 ${c.className ?? ""}`}>{c.render(row)}</td>
                  ))}
                  {canWrite && (
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Button variant="ghost" size="sm" aria-label={`Edit ${itemLabel}`} onClick={() => { save.reset(); setEditing({ ...row }); }}>
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${itemLabel}`}
                        onClick={() => { if (confirm(`Delete this ${itemLabel}?`)) remove.mutate(row.id); }}
                      >
                        <Trash2 size={14} aria-hidden="true" className="text-red-700" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {list.data.total !== undefined && list.data.total > list.data.items.length && (
            <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-600">Showing {list.data.items.length} of {list.data.total}. Search to narrow.</p>
          )}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`${editing?.id ? "Edit" : "Add"} ${itemLabel}`} wide={fields.length > 8}>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(editing);
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {fields.map((f) => {
              const v = editing[f.name];
              if (f.type === "checkbox")
                return (
                  <div key={f.name} className="flex items-end pb-2">
                    <Checkbox label={f.label} checked={!!v} onChange={(c) => set(f.name, c)} />
                  </div>
                );
              if (f.type === "select")
                return (
                  <Select key={f.name} label={f.label} required={f.required} value={v ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                    <option value="">{f.nullable ? "Any" : "Choose"}</option>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </Select>
                );
              if (f.type === "textarea")
                return <Textarea key={f.name} label={f.label} className="sm:col-span-2" rows={3} value={v ?? ""} onChange={(e) => set(f.name, e.target.value)} />;
              return (
                <Input
                  key={f.name}
                  label={f.label}
                  hint={f.hint}
                  type={f.type ?? "text"}
                  step={f.step ?? (f.type === "number" ? "any" : undefined)}
                  required={f.required}
                  value={v ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                />
              );
            })}
            <div className="sm:col-span-2">
              <ErrorText error={save.error} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving" : "Save"}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
