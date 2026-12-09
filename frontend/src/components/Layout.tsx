import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Calculator,
  Car,
  FileText,
  KanbanSquare,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Settings,
  Sparkles,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime } from "../lib/format";
import { useTheme, type ThemeMode } from "../lib/theme";
import { Spinner, cx } from "./ui";

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; match?: string[] };

const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/calculate", label: "Calculate", icon: Calculator },
  { to: "/quotes", label: "Quotes", icon: FileText },
  { to: "/inventory", label: "Inventory", icon: Car },
  { to: "/crm/pipeline", label: "CRM", icon: KanbanSquare, match: ["/crm"] },
  { to: "/rates", label: "Rate data", icon: Landmark, match: ["/rates", "/pricing", "/tax-locations"] },
  { to: "/assistant", label: "AI assistant", icon: Sparkles },
];

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#151f33" />
      <path d="M8 21h16M10 21l2-7h8l2 7M12 14l1.5-4h5L20 14" stroke="#2dd4bf" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function isActive(item: NavItem, path: string) {
  if (item.match) return item.match.some((m) => path === m || path.startsWith(`${m}/`));
  if (item.end) return path === item.to;
  return path === item.to || path.startsWith(`${item.to}/`);
}

/** Close a popover on outside click or Escape */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/** Icon button on the dark rail, with a label that slides out on hover and keyboard focus */
function RailTip({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink-2 px-2.5 py-1.5 text-xs font-semibold text-snow opacity-0 shadow-pop ring-1 ring-white/10 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {label}
    </span>
  );
}

const railBtn = "group relative grid h-11 w-11 place-items-center rounded-xl transition-colors";

type Notification = { id: number; title: string; body: string; link: string; is_read: boolean; created_at: string };

function Notifications({ placement }: { placement: "rail" | "bar" }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ["notif-summary"], queryFn: () => api<{ unread: number }>("/notifications/summary"), refetchInterval: 60_000 });
  const list = useQuery({ queryKey: ["notifs"], queryFn: () => api<{ items: Notification[] }>("/notifications?limit=15"), enabled: open });
  const ref = useDismiss(open, () => setOpen(false));
  const unread = summary.data?.unread ?? 0;
  const label = `Notifications${unread ? `, ${unread} unread` : ""}`;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        aria-expanded={open}
        className={placement === "rail" ? cx(railBtn, "text-faint hover:bg-white/5 hover:text-snow", open && "bg-white/10 text-snow") : "relative grid h-10 w-10 place-items-center rounded-lg text-fg-2 hover:bg-surface-3"}
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && <span className="num absolute right-1 top-1 min-w-4 rounded-full bg-bad-strong px-1 text-center text-xs font-bold leading-4 text-snow">{unread > 9 ? "9+" : unread}</span>}
        {placement === "rail" && !open && <RailTip label="Notifications" />}
      </button>
      {open && (
        <div
          className={cx(
            "absolute z-50 w-80 overflow-hidden rounded-xl border border-line bg-surface text-fg shadow-pop",
            placement === "rail" ? "bottom-0 left-full ml-3" : "right-0 top-full mt-2",
          )}
        >
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            <button
              type="button"
              className="text-xs font-semibold text-accent-fg hover:underline"
              onClick={async () => {
                await api("/notifications/mark_read", { method: "POST" });
                qc.invalidateQueries({ queryKey: ["notif-summary"] });
                qc.invalidateQueries({ queryKey: ["notifs"] });
              }}
            >
              Mark all read
            </button>
          </div>
          <ul className="scroll-thin max-h-96 divide-y divide-line overflow-y-auto">
            {list.data?.items.length ? (
              list.data.items.map((n) => (
                <li key={n.id} className={cx(!n.is_read && "bg-accent-soft/60")}>
                  <Link to={n.link || "/"} onClick={() => setOpen(false)} className="block px-3 py-2 hover:bg-surface-2">
                    <p className="text-sm font-medium text-fg">{n.title}</p>
                    {n.body && <p className="line-clamp-2 text-xs text-fg-2">{n.body}</p>}
                    <p className="mt-0.5 text-xs text-muted">{dateTime(n.created_at)}</p>
                  </Link>
                </li>
              ))
            ) : (
              <li className="px-3 py-6 text-center text-sm text-muted">{list.isLoading ? "Loading" : "You are all caught up."}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

const THEMES: { id: ThemeMode; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "Match device", icon: Monitor },
];

function AccountMenu({ placement }: { placement: "rail" | "bar" }) {
  const { user, logout } = useAuth();
  const { mode, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const name = user?.full_name || user?.email || "";
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "U";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={placement === "rail" ? cx(railBtn, "hover:bg-white/5") : "grid h-10 w-10 place-items-center rounded-lg hover:bg-surface-3"}
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-strong text-xs font-bold text-snow" aria-hidden="true">{initials}</span>
        <span className="sr-only">Account menu for {name}</span>
        {placement === "rail" && !open && <RailTip label="Account" />}
      </button>
      {open && (
        <div className={cx("absolute z-50 w-64 rounded-xl border border-line bg-surface p-1.5 text-fg shadow-pop", placement === "rail" ? "bottom-0 left-full ml-3" : "right-0 top-full mt-2")}>
          <div className="px-2.5 py-2">
            <p className="truncate text-sm font-semibold">{user?.full_name || "Your account"}</p>
            <p className="truncate text-xs text-muted">{user?.email}</p>
            <p className="mt-1 text-xs capitalize text-muted">{user?.role}</p>
          </div>
          <div className="border-t border-line px-2.5 py-2">
            <p className="mb-1.5 text-xs font-semibold text-muted">Appearance</p>
            <div role="group" aria-label="Appearance" className="grid grid-cols-3 gap-1 rounded-lg bg-surface-3 p-0.5">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={mode === t.id}
                  onClick={() => setMode(t.id)}
                  title={t.label}
                  className={cx("flex flex-col items-center gap-0.5 rounded-md px-1 py-1.5 text-xs font-semibold", mode === t.id ? "bg-surface text-fg shadow-card" : "text-muted hover:text-fg")}
                >
                  <t.icon size={15} aria-hidden="true" />
                  {t.id === "system" ? "Auto" : t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-line pt-1">
            <Link to="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-surface-3">
              <Settings size={16} aria-hidden="true" /> Settings
            </Link>
            <button type="button" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-bad hover:bg-bad-soft">
              <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const path = location.pathname;
  useEffect(() => setDrawer(false), [path]);

  return (
    <div className="min-h-screen lg:pl-[72px]">
      <a href="#main" className="sr-only z-50 rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>

      {/* Desktop icon rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[72px] flex-col items-center border-r border-white/5 bg-ink py-4 lg:flex">
        <Link to="/" aria-label="BrokerDesk home" className="group relative mb-5 rounded-xl">
          <Logo className="h-10 w-10" />
          <RailTip label="BrokerDesk" />
        </Link>
        <nav aria-label="Main" className="flex flex-1 flex-col items-center gap-1.5">
          {NAV.map((item) => {
            const active = isActive(item, path);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={cx(railBtn, active ? "bg-accent-strong text-snow shadow-pop" : "text-faint hover:bg-white/5 hover:text-snow")}
              >
                <item.icon size={20} aria-hidden="true" />
                <RailTip label={item.label} />
              </NavLink>
            );
          })}
        </nav>
        <div className="flex flex-col items-center gap-1.5">
          <Notifications placement="rail" />
          <NavLink
            to="/settings"
            aria-label="Settings"
            aria-current={path.startsWith("/settings") ? "page" : undefined}
            className={cx(railBtn, path.startsWith("/settings") ? "bg-accent-strong text-snow" : "text-faint hover:bg-white/5 hover:text-snow")}
          >
            <Settings size={20} aria-hidden="true" />
            <RailTip label="Settings" />
          </NavLink>
          <AccountMenu placement="rail" />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/95 px-3 backdrop-blur lg:hidden">
        <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-fg-2 hover:bg-surface-3" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer}>
          <Menu size={20} aria-hidden="true" />
        </button>
        <Link to="/" className="flex items-center gap-2 font-bold tracking-tight text-fg">
          <Logo className="h-7 w-7" /> BrokerDesk
        </Link>
        <div className="ml-auto flex items-center gap-1">
          <Notifications placement="bar" />
          <AccountMenu placement="bar" />
        </div>
      </header>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/60" onClick={() => setDrawer(false)} aria-hidden="true" />
          <aside className="scroll-thin absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-ink p-4">
            <div className="mb-4 flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-snow"><Logo className="h-8 w-8" /> BrokerDesk</span>
              <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="grid h-10 w-10 place-items-center rounded-lg text-faint hover:bg-white/10 hover:text-snow">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Main" className="flex flex-col gap-1">
              {[...NAV, { to: "/settings", label: "Settings", icon: Settings }].map((item) => {
                const active = isActive(item, path);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    className={cx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold", active ? "bg-accent-strong text-snow" : "text-faint hover:bg-white/5 hover:text-snow")}
                  >
                    <item.icon size={19} aria-hidden="true" />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
