import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Badge, Button, Card, ErrorText, Input, Modal, PageHeader, Select, Tabs, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { useAuth, type User } from "../lib/auth";
import { dateTime } from "../lib/format";

type Org = { id: number; name: string; settings: Record<string, any> };
type Token = { id: number; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked: boolean };

function Workspace() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const org = useQuery({ queryKey: ["org"], queryFn: () => api<Org>("/account/org") });
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!org.data) return;
    const s = org.data.settings;
    setF({
      name: org.data.name,
      default_terms: (s.default_terms ?? []).join(", "),
      finance_terms: (s.finance_terms ?? []).join(", "),
      default_mileage: String(s.default_mileage ?? 10000),
      default_doc_fee: String(s.default_doc_fee ?? 0),
      default_broker_fee: String(s.default_broker_fee ?? 0),
      renewal_window_months: String(s.renewal_window_months ?? 6),
      quote_disclaimer: s.quote_disclaimer ?? "",
    });
  }, [org.data]);
  const save = useMutation({
    mutationFn: () => {
      const terms = (s: string) => s.split(",").map((x) => Number(x.trim())).filter((n) => n > 0);
      return api("/account/org", {
        method: "PATCH",
        body: {
          name: f.name,
          settings: {
            default_terms: terms(f.default_terms), finance_terms: terms(f.finance_terms), default_mileage: Number(f.default_mileage),
            default_doc_fee: Number(f.default_doc_fee), default_broker_fee: Number(f.default_broker_fee),
            renewal_window_months: Number(f.renewal_window_months), quote_disclaimer: f.quote_disclaimer,
          },
        },
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["org"] }),
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const disabled = !can("manager");
  return (
    <Card title="Workspace and quote defaults">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid gap-3 sm:grid-cols-2">
        <Input label="Company name" className="sm:col-span-2" disabled={disabled} value={f.name ?? ""} onChange={set("name")} />
        <Input label="Default lease terms" hint="Comma separated months" disabled={disabled} value={f.default_terms ?? ""} onChange={set("default_terms")} />
        <Input label="Default finance terms" disabled={disabled} value={f.finance_terms ?? ""} onChange={set("finance_terms")} />
        <Input label="Default miles per year" type="number" disabled={disabled} value={f.default_mileage ?? ""} onChange={set("default_mileage")} />
        <Input label="Default doc fee" type="number" disabled={disabled} value={f.default_doc_fee ?? ""} onChange={set("default_doc_fee")} />
        <Input label="Default broker fee" type="number" disabled={disabled} value={f.default_broker_fee ?? ""} onChange={set("default_broker_fee")} />
        <Input label="Renewal window (months)" type="number" disabled={disabled} value={f.renewal_window_months ?? ""} onChange={set("renewal_window_months")} />
        <Textarea label="Quote disclaimer" className="sm:col-span-2" rows={2} disabled={disabled} value={f.quote_disclaimer ?? ""} onChange={set("quote_disclaimer")} />
        <div className="sm:col-span-2"><ErrorText error={save.error} /></div>
        {!disabled && <div className="flex justify-end sm:col-span-2"><Button type="submit" disabled={save.isPending}>{save.isSuccess ? "Saved" : "Save"}</Button></div>}
      </form>
    </Card>
  );
}

function Team() {
  const qc = useQueryClient();
  const { can, user: me } = useAuth();
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/account/users") });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ email: "", full_name: "", role: "member", password: "" });
  const add = useMutation({ mutationFn: () => api("/account/users", { body: f }), onSuccess: () => { setOpen(false); qc.invalidateQueries({ queryKey: ["users"] }); } });
  const update = useMutation({ mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api(`/account/users/${id}`, { method: "PATCH", body }), onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }) });
  return (
    <Card title="Team" actions={can("manager") && <Button size="sm" onClick={() => { add.reset(); setOpen(true); }}>Add user</Button>}>
      <ErrorText error={update.error} />
      <ul className="divide-y divide-line">
        {users.data?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <p className="text-sm font-medium text-fg">{u.full_name || u.email} {!u.is_active && <Badge tone="red">Inactive</Badge>}</p>
              <p className="text-xs text-muted">{u.email}</p>
            </div>
            {can("manager") && u.id !== me?.id ? (
              <div className="flex items-center gap-2">
                <Select aria-label={`Role for ${u.email}`} value={u.role} onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value } })}>
                  <option value="member">Member</option><option value="manager">Manager</option><option value="owner">Owner</option>
                </Select>
                <Button size="sm" variant="secondary" onClick={() => update.mutate({ id: u.id, body: { is_active: !u.is_active } })}>{u.is_active ? "Deactivate" : "Activate"}</Button>
              </div>
            ) : (
              <Badge tone="teal">{u.role}</Badge>
            )}
          </li>
        ))}
      </ul>
      <Modal open={open} onClose={() => setOpen(false)} title="Add user">
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="space-y-3">
          <Input label="Name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          <Input label="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="member">Member</option><option value="manager">Manager</option>
          </Select>
          <Input label="Temporary password" type="password" minLength={10} required hint="Share it privately; they can change it after signing in" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <ErrorText error={add.error} />
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit">Add</Button></div>
        </form>
      </Modal>
    </Card>
  );
}

function Security() {
  const [f, setF] = useState({ current_password: "", new_password: "" });
  const change = useMutation({ mutationFn: () => api("/auth/change-password", { body: f }), onSuccess: () => setF({ current_password: "", new_password: "" }) });
  return (
    <Card title="Password">
      <form onSubmit={(e) => { e.preventDefault(); change.mutate(); }} className="grid gap-3 sm:grid-cols-2">
        <Input label="Current password" type="password" autoComplete="current-password" required value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} />
        <Input label="New password" type="password" autoComplete="new-password" minLength={10} required value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} />
        <div className="sm:col-span-2"><ErrorText error={change.error} />{change.isSuccess && <p role="status" className="text-sm text-accent-fg">Password changed. Other sessions were signed out.</p>}</div>
        <div className="flex justify-end sm:col-span-2"><Button type="submit">Change password</Button></div>
      </form>
    </Card>
  );
}

function Connect() {
  const qc = useQueryClient();
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: () => api<Token[]>("/account/tokens") });
  const [name, setName] = useState("Claude");
  const [fresh, setFresh] = useState<string | null>(null);
  const create = useMutation({ mutationFn: () => api<{ token: string }>("/account/tokens", { body: { name } }), onSuccess: (r) => { setFresh(r.token); qc.invalidateQueries({ queryKey: ["tokens"] }); } });
  const revoke = useMutation({ mutationFn: (id: number) => api(`/account/tokens/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["tokens"] }) });
  const url = `${window.location.origin}/mcp/`;
  return (
    <Card title="Connect Claude or another AI app (MCP)">
      <div className="space-y-4 text-sm">
        <p className="text-fg-2">The AI app sees exactly what your account sees: CRM, quotes, inventory and live quoting from your rate sheet.</p>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Server URL</p>
          <code className="mt-1 block break-all rounded-lg bg-surface-3 px-3 py-2 font-mono text-sm">{url}</code>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="flex flex-wrap items-end gap-2">
          <Input label="Token name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit">Create token</Button>
        </form>
        {fresh && (
          <div className="space-y-2 rounded-lg border border-warn/40 bg-warn-soft p-3">
            <p className="font-medium text-warn">Copy this token now. It will not be shown again.</p>
            <code className="block break-all font-mono text-sm">{fresh}</code>
            <p className="text-fg">Claude Code:</p>
            <code className="block break-all rounded bg-surface px-2 py-1 font-mono text-xs">claude mcp add --transport http brokerdesk {url} --header "Authorization: Bearer {fresh}"</code>
            <p className="text-fg">Apps that use a JSON config:</p>
            <pre className="overflow-x-auto rounded bg-surface px-2 py-1 font-mono text-xs">{JSON.stringify({ mcpServers: { brokerdesk: { url, headers: { Authorization: `Bearer ${fresh}` } } } }, null, 2)}</pre>
          </div>
        )}
        <ul className="divide-y divide-line">
          {tokens.data?.filter((t) => !t.revoked).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{t.name} <span className="font-mono text-xs text-muted">{t.prefix}...</span></p>
                <p className="text-xs text-muted">Created {dateTime(t.created_at)}{t.last_used_at ? `, last used ${dateTime(t.last_used_at)}` : ", never used"}</p>
              </div>
              <Button size="sm" variant="danger" onClick={() => revoke.mutate(t.id)}>Revoke</Button>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">One click OAuth sign in for Claude.ai and ChatGPT connectors is on the roadmap. Until then, use a token with clients that accept custom headers.</p>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const [tab, setTab] = useState<"workspace" | "team" | "security" | "connect">("workspace");
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" subtitle="Workspace defaults, your team, your password and AI connections." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "workspace", label: "Workspace" }, { id: "team", label: "Team" }, { id: "security", label: "Password" }, { id: "connect", label: "AI connections" }]} />
      {tab === "workspace" && <Workspace />}
      {tab === "team" && <Team />}
      {tab === "security" && <Security />}
      {tab === "connect" && <Connect />}
    </div>
  );
}
