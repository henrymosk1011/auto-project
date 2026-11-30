import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  Bot,
  Calculator,
  Car,
  FileText,
  Gauge,
  KanbanSquare,
  Landmark,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Tags,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime } from "../lib/format";
import { cx } from "./ui";

const NAV = [
  { section: "Desk", items: [
    { to: "/", label: "Dashboard", icon: Gauge, end: true },
    { to: "/calculate", label: "Calculator", icon: Calculator },
    { to: "/quotes", label: "Quotes", icon: FileText },
    { to: "/inventory", label: "Inventory", icon: Car },
  ]},
  { section: "CRM", items: [
    { to: "/crm/pipeline", label: "Pipeline", icon: KanbanSquare },
    { to: "/crm/people", label: "People", icon: Users },
    { to: "/crm/reports", label: "Reports", icon: BarChart3 },
  ]},
  { section: "Data", items: [
    { to: "/pricing", label: "Pricing index", icon: Tags },
    { to: "/rates", label: "Rate sheets", icon: Landmark },
    { to: "/tax-locations", label: "Tax locations", icon: Receipt },
  ]},
  { section: "More", items: [
    { to: "/assistant", label: "AI assistant", icon: Bot },
    { to: "/settings", label: "Settings", icon: Settings },
  ]},
];

type Notification = { id: number; title: string; body: string; link: string; is_read: boolean; created_at: string };

function Notifications() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ["notif-summary"], queryFn: () => api<{ unread: number }>("/notifications/summary"), refetchInterval: 60_000 });
  const list = useQuery({ queryKey: ["notifs"], queryFn: () => api<{ items: Notification[] }>("/notifications?limit=15"), enabled: open });
  const unread = summary.data?.unread ?? 0;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-slate-700 hover:bg-slate-100"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        aria-expanded={open}
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-xs leading-4 text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            <button
              type="button"
              className="text-xs font-medium text-accent-strong hover:underline"
              onClick={async () => {
                await api("/notifications/mark_read", { method: "POST" });
                qc.invalidateQueries({ queryKey: ["notif-summary"] });
                qc.invalidateQueries({ queryKey: ["notifs"] });
              }}
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {list.data?.items.length ? (
              list.data.items.map((n) => (
                <li key={n.id} className={cx("px-3 py-2", !n.is_read && "bg-accent-soft/50")}>
                  <Link to={n.link || "/"} onClick={() => setOpen(false)} className="block">
                    <p className="text-sm font-medium text-slate-900">{n.title}</p>
                    {n.body && <p className="line-clamp-2 text-xs text-slate-700">{n.body}</p>}
                    <p className="mt-0.5 text-xs text-slate-600">{dateTime(n.created_at)}</p>
                  </Link>
                </li>
              ))
            ) : (
              <li className="px-3 py-4 text-sm text-slate-600">Nothing new.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const nav = (
    <nav aria-label="Main" className="flex flex-col gap-5 px-3 py-4">
      {NAV.map((group) => (
        <div key={group.section}>
          <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">{group.section}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cx("flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium", isActive ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white")
                  }
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col bg-ink lg:flex">
        <Link to="/" className="flex items-center gap-2 px-5 pb-2 pt-5 text-white">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span className="text-base font-semibold tracking-tight">BrokerDesk</span>
        </Link>
        <div className="flex-1 overflow-y-auto">{nav}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/60" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-64 overflow-y-auto bg-ink">
            <div className="flex items-center justify-between px-5 pt-4 text-white">
              <span className="font-semibold">BrokerDesk</span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded p-1 hover:bg-white/10">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
        <button type="button" className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
          <Menu size={20} aria-hidden="true" />
        </button>
        <div className="ml-auto flex items-center gap-2">
          <Notifications key={location.pathname} />
          <div className="hidden text-right sm:block">
            <p className="text-sm font-medium leading-tight text-slate-900">{user?.full_name || user?.email}</p>
            <p className="text-xs capitalize leading-tight text-slate-600">{user?.role}</p>
          </div>
          <button type="button" onClick={logout} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100" aria-label="Sign out">
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
