import { useQuery } from "@tanstack/react-query";
import { Calculator, Car, CircleDollarSign, FileText, Handshake, KanbanSquare, ListTodo, Target, Users, Zap } from "lucide-react";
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
            <Stat label="Deals this month" value={d.data.deals_this_month} icon={Handshake} />
            <Stat label="Profit this month" value={money0(d.data.profit_this_month)} icon={CircleDollarSign} />
            <Stat label="Open leads" value={d.data.open_opportunities} icon={Target} />
            <Stat label="Quotes this week" value={d.data.quotes_this_week} icon={FileText} />
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card title="Your open tasks" icon={ListTodo} className="lg:col-span-2">
              {d.data.tasks.length ? (
                <ul className="divide-y divide-line">
                  {d.data.tasks.map((t) => (
                    <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <p className="text-sm text-fg">{t.body}</p>
                        {t.person_id && (
                          <Link to={`/crm/people/${t.person_id}`} className="text-xs font-medium text-accent-fg hover:underline">Open customer</Link>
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
            <Card title="Quick actions" icon={Zap}>
              <div className="flex flex-col gap-2">
                <Link to="/calculate" className="flex items-center gap-2 rounded-lg bg-accent-strong px-3 py-2.5 text-sm font-medium text-snow hover:bg-accent-deep">
                  <Calculator size={18} aria-hidden="true" /> Calculate a deal
                </Link>
                <Link to="/crm/pipeline" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-fg ring-1 ring-line-strong hover:bg-surface-2">
                  <KanbanSquare size={18} aria-hidden="true" /> Pipeline
                </Link>
                <Link to="/inventory" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-fg ring-1 ring-line-strong hover:bg-surface-2">
                  <Car size={18} aria-hidden="true" /> Inventory
                </Link>
                <Link to="/crm/people" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-fg ring-1 ring-line-strong hover:bg-surface-2">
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
