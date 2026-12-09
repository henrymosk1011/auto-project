import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CrudPage } from "../components/CrudPage";
import { UploadButton } from "../components/UploadButton";
import { DataBar } from "../components/SectionNav";
import { Badge, Button, PageHeader, Tabs } from "../components/ui";
import { api, downloadFile, type Page } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, money, pct } from "../lib/format";

type Lender = { id: number; name: string; acquisition_fee: number; active: boolean; notes: string };
type Tab = "lease" | "finance" | "rebates" | "lenders";

export default function RateSheets() {
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>("lease");
  const lenders = useQuery({ queryKey: ["lenders"], queryFn: () => api<Page<Lender>>("/rates/lenders?limit=500") });
  const lenderOptions = (lenders.data?.items ?? []).map((l) => ({ value: l.id, label: l.name }));
  const lenderName = (id: number | null) => lenders.data?.items.find((l) => l.id === id)?.name ?? "";
  const canWrite = can("manager");
  const vehicleFields = [
    { name: "make", label: "Make", required: true },
    { name: "model", label: "Model (blank for all)", nullable: true },
    { name: "trim", label: "Trim (blank for all)", nullable: true },
    { name: "model_year", label: "Year (blank for any)", type: "number" as const },
  ];
  const validity = [
    { name: "program_code", label: "Program code" },
    { name: "valid_from", label: "Valid from", type: "date" as const },
    { name: "valid_to", label: "Valid to", type: "date" as const },
    { name: "notes", label: "Notes", type: "textarea" as const },
  ];

  return (
    <div>
      <DataBar />
      <PageHeader
        title="Rate sheets"
        subtitle="Your lender programs. Update them each month from the lender bulletins. Only managers and owners can edit."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "lease", label: "Lease programs" },
          { id: "finance", label: "Finance programs" },
          { id: "rebates", label: "Rebates" },
          { id: "lenders", label: "Lenders" },
        ]}
      />
      {tab === "lease" && (
        <CrudPage<any>
          endpoint="/rates/lease-programs"
          queryKey="lease-programs"
          itemLabel="lease program"
          canWrite={canWrite}
          toolbar={
            canWrite && (
              <>
                <Button variant="secondary" onClick={() => downloadFile("/rates/templates/lease.csv", "lease-template.csv")}>Template</Button>
                <UploadButton path="/rates/lease-programs/upload?replace_existing=true" label="Upload sheet" invalidate="lease-programs" />
              </>
            )
          }
          defaults={{ term_months: 36, annual_miles: 10000, max_mf_markup: 0.0004 }}
          fields={[
            { name: "lender_id", label: "Lender", type: "select", options: lenderOptions, required: true },
            ...vehicleFields,
            { name: "term_months", label: "Term (months)", type: "number", required: true },
            { name: "annual_miles", label: "Miles per year", type: "number", required: true },
            { name: "residual_pct", label: "Residual %", type: "number", required: true },
            { name: "money_factor", label: "Base money factor", type: "number", step: "0.00001", required: true },
            { name: "max_mf_markup", label: "Max markup", type: "number", step: "0.00001" },
            { name: "acquisition_fee", label: "Acquisition fee (blank uses lender)", type: "number" },
            ...validity,
          ]}
          columns={[
            { label: "Lender", render: (r) => lenderName(r.lender_id) },
            { label: "Vehicle", render: (r) => <span className="font-medium">{[r.model_year, r.make, r.model ?? "All models", r.trim].filter(Boolean).join(" ")}</span> },
            { label: "Term", render: (r) => r.term_months, className: "num text-right" },
            { label: "Miles", render: (r) => r.annual_miles.toLocaleString(), className: "num text-right" },
            { label: "Residual", render: (r) => pct(r.residual_pct), className: "num text-right" },
            { label: "MF", render: (r) => r.money_factor.toFixed(5), className: "num text-right" },
            { label: "Valid", render: (r) => (r.valid_to ? `to ${date(r.valid_to)}` : "Open") },
          ]}
        />
      )}
      {tab === "finance" && (
        <CrudPage<any>
          endpoint="/rates/finance-programs"
          queryKey="finance-programs"
          itemLabel="finance program"
          canWrite={canWrite}
          toolbar={
            canWrite && (
              <>
                <Button variant="secondary" onClick={() => downloadFile("/rates/templates/finance.csv", "finance-template.csv")}>Template</Button>
                <UploadButton path="/rates/finance-programs/upload?replace_existing=true" label="Upload sheet" invalidate="finance-programs" />
              </>
            )
          }
          defaults={{ term_months: 60, max_rate_markup: 2 }}
          fields={[
            { name: "lender_id", label: "Lender", type: "select", options: lenderOptions, required: true },
            ...vehicleFields,
            { name: "is_used", label: "Used vehicles", type: "checkbox" },
            { name: "term_months", label: "Term (months)", type: "number", required: true },
            { name: "apr", label: "APR %", type: "number", step: "0.01", required: true },
            { name: "max_rate_markup", label: "Max rate markup %", type: "number", step: "0.01" },
            ...validity,
          ]}
          columns={[
            { label: "Lender", render: (r) => lenderName(r.lender_id) },
            { label: "Vehicle", render: (r) => <span className="font-medium">{[r.model_year, r.make, r.model ?? "All models"].filter(Boolean).join(" ")} {r.is_used && <Badge>Used</Badge>}</span> },
            { label: "Term", render: (r) => r.term_months, className: "num text-right" },
            { label: "APR", render: (r) => pct(r.apr), className: "num text-right" },
            { label: "Valid", render: (r) => (r.valid_to ? `to ${date(r.valid_to)}` : "Open") },
          ]}
        />
      )}
      {tab === "rebates" && (
        <CrudPage<any>
          endpoint="/rates/rebates"
          queryKey="rebates"
          itemLabel="rebate"
          canWrite={canWrite}
          defaults={{ applies_to: "all", stackable: true, auto_apply: true, active: true }}
          fields={[
            { name: "name", label: "Name", required: true },
            { name: "amount", label: "Amount", type: "number", required: true },
            ...vehicleFields,
            { name: "applies_to", label: "Applies to", type: "select", options: ["all", "lease", "finance", "cash"].map((v) => ({ value: v, label: v })) },
            { name: "lender_id", label: "Only with lender", type: "select", options: lenderOptions, nullable: true },
            { name: "exclusive_group", label: "Exclusive group", nullable: true, hint: "Only the largest rebate in a group applies, for example loyalty vs conquest" },
            { name: "requires_proof", label: "Proof required" },
            { name: "stackable", label: "Stacks with others", type: "checkbox" },
            { name: "auto_apply", label: "Apply automatically", type: "checkbox" },
            { name: "active", label: "Active", type: "checkbox" },
            { name: "valid_from", label: "Valid from", type: "date" },
            { name: "valid_to", label: "Valid to", type: "date" },
          ]}
          columns={[
            { label: "Rebate", render: (r) => <span className="font-medium">{r.name}</span> },
            { label: "Vehicle", render: (r) => [r.model_year, r.make, r.model ?? "All models"].filter(Boolean).join(" ") },
            { label: "Amount", render: (r) => money(r.amount), className: "num text-right" },
            { label: "Type", render: (r) => r.applies_to },
            { label: "Rules", render: (r) => <span className="flex flex-wrap gap-1">{!r.auto_apply && <Badge tone="amber">Needs proof</Badge>}{!r.stackable && <Badge>Solo</Badge>}{r.exclusive_group && <Badge tone="blue">{r.exclusive_group}</Badge>}{!r.active && <Badge tone="red">Off</Badge>}</span> },
          ]}
        />
      )}
      {tab === "lenders" && (
        <CrudPage<Lender>
          endpoint="/rates/lenders"
          queryKey="lenders"
          itemLabel="lender"
          canWrite={canWrite}
          defaults={{ active: true, acquisition_fee: 0 }}
          fields={[
            { name: "name", label: "Name", required: true },
            { name: "acquisition_fee", label: "Acquisition fee", type: "number" },
            { name: "active", label: "Active", type: "checkbox" },
            { name: "notes", label: "Notes", type: "textarea" },
          ]}
          columns={[
            { label: "Lender", render: (r) => <span className="font-medium">{r.name}</span> },
            { label: "Acquisition fee", render: (r) => money(r.acquisition_fee), className: "num text-right" },
            { label: "Status", render: (r) => (r.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>) },
          ]}
        />
      )}
    </div>
  );
}
