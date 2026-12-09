import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { BarChart3, KanbanSquare, Landmark, Receipt, Tags, Users } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { api } from "../lib/api";
import { cx } from "./ui";

type Tab = { to: string; label: string; icon: LucideIcon };

function TabLinks({ tabs, label }: { tabs: Tab[]; label: string }) {
  return (
    <nav aria-label={label} className="scroll-thin -mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={false}
          className={({ isActive }) =>
            cx(
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
              isActive ? "bg-accent-soft text-accent-fg" : "text-muted hover:bg-surface-3 hover:text-fg",
            )
          }
        >
          <t.icon size={16} aria-hidden="true" />
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** Top bar for a group of related pages: workspace name, section tabs and page actions */
export function SectionBar({ title, tabs, label, children, below }: { title: ReactNode; tabs: Tab[]; label: string; children?: ReactNode; below?: ReactNode }) {
  return (
    <div className="-mx-4 -mt-6 mb-5 border-b border-line bg-surface px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex shrink-0 items-center gap-3">{title}</div>
        <TabLinks tabs={tabs} label={label} />
        {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      {below}
    </div>
  );
}

const CRM_TABS: Tab[] = [
  { to: "/crm/pipeline", label: "Pipeline", icon: KanbanSquare },
  { to: "/crm/people", label: "People", icon: Users },
  { to: "/crm/reports", label: "Reports", icon: BarChart3 },
];

function OrgName() {
  const org = useQuery({ queryKey: ["org"], queryFn: () => api<{ name: string; settings: Record<string, unknown> }>("/account/org") });
  return <p className="max-w-[16rem] truncate text-base font-bold tracking-tight text-fg">{org.data?.name ?? "CRM"}</p>;
}

export function CrmBar({ children, extraTitle, below }: { children?: ReactNode; extraTitle?: ReactNode; below?: ReactNode }) {
  return (
    <SectionBar
      label="CRM sections"
      tabs={CRM_TABS}
      below={below}
      title={
        <>
          <OrgName />
          {extraTitle}
        </>
      }
    >
      {children}
    </SectionBar>
  );
}

const DATA_TABS: Tab[] = [
  { to: "/rates", label: "Rate sheets", icon: Landmark },
  { to: "/pricing", label: "Pricing index", icon: Tags },
  { to: "/tax-locations", label: "Tax locations", icon: Receipt },
];

export function DataBar({ children }: { children?: ReactNode }) {
  return (
    <SectionBar label="Rate data sections" tabs={DATA_TABS} title={<p className="text-base font-bold tracking-tight text-fg">Rate data</p>}>
      {children}
    </SectionBar>
  );
}
