import { useQuery } from "@tanstack/react-query";
import { Calculator, KanbanSquare, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge, Card, Empty, PageHeader, Spinner, Stat } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime, money0 } from "../lib/format";

type Dash = {
  deals_this_month: number;
  profit_this_month: number;
  open_opportunities: number;
  quotes_this_week: number;
  people: number;
  tasks: { id: number; body: string; due_at: string | null; person_id: number | null; overdue: boolean }[];
};

export default function Dashboard() {
  const { user } = useAuth();
  const d = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  return (
    <div>
      <PageHeader title={`Hi ${user?.full_name?.split(" ")[0] || "there"}`} subtitle="Here is where things stand this month." />
      {d.isLoading || !d.data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Deals this month" value={d.data.deals_this_month} />
            <Stat label="Profit this month" value={money0(d.data.profit_this_month)} />
            <Stat label="Open opportunities" value={d.data.open_opportunities} />
            <Stat label="Quotes this week" value={d.data.quotes_this_week} />
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card title="Your open tasks" className="lg:col-span-2">
              {d.data.tasks.length ? (
                <ul className="divide-y divide-slate-100">
                  {d.data.tasks.map((t) => (
                    <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <p className="text-sm text-slate-900">{t.body}</p>
                        {t.person_id && (
                          <Link to={`/crm/people/${t.person_id}`} className="text-xs font-medium text-accent-strong hover:underline">Open customer</Link>
                        )}
                      </div>
                      <Badge tone={t.overdue ? "red" : "slate"}>{t.due_at ? dateTime(t.due_at) : "No due date"}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No open tasks">Add tasks from a customer's timeline.</Empty>
              )}
            </Card>
            <Card title="Quick actions">
              <div className="flex flex-col gap-2">
                <Link to="/calculate" className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-medium text-white hover:bg-accent-strong">
                  <Calculator size={18} aria-hidden="true" /> New quote
                </Link>
                <Link to="/crm/pipeline" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">
                  <KanbanSquare size={18} aria-hidden="true" /> Pipeline
                </Link>
                <Link to="/crm/people" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">
                  <Users size={18} aria-hidden="true" /> People ({d.data.people})
                </Link>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
