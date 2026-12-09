import { Download } from "lucide-react";
import { CrudPage } from "../components/CrudPage";
import { UploadButton } from "../components/UploadButton";
import { DataBar } from "../components/SectionNav";
import { Button, PageHeader } from "../components/ui";
import { downloadFile } from "../lib/api";
import { date, money } from "../lib/format";

type Row = { id: number; model_year: number; make: string; model: string; trim: string; msrp: number; invoice: number | null; target_price: number | null; broker_fee: number | null; updated_at: string };

export default function Pricing() {
  return (
    <div>
      <DataBar />
      <PageHeader title="Pricing index" subtitle="MSRP, invoice and target price entered once and shared with your whole team. The calculator fills from here." />
      <CrudPage<Row>
        endpoint="/pricing"
        queryKey="pricing"
        itemLabel="vehicle"
        toolbar={
          <>
            <Button variant="secondary" onClick={() => downloadFile("/rates/templates/pricing.csv", "pricing-template.csv")}>Template</Button>
            <Button variant="secondary" onClick={() => downloadFile("/pricing/export.csv", "pricing.csv")}><Download size={16} aria-hidden="true" /> Export</Button>
            <UploadButton path="/pricing/upload" label="Upload CSV" invalidate="pricing" />
          </>
        }
        defaults={{ model_year: new Date().getFullYear() }}
        fields={[
          { name: "model_year", label: "Year", type: "number", required: true },
          { name: "make", label: "Make", required: true },
          { name: "model", label: "Model", required: true },
          { name: "trim", label: "Trim" },
          { name: "msrp", label: "MSRP", type: "number", required: true },
          { name: "invoice", label: "Invoice", type: "number" },
          { name: "target_price", label: "Target selling price", type: "number" },
          { name: "broker_fee", label: "Default profit", type: "number", hint: "Added to the target price as your profit in the calculator" },
          { name: "notes", label: "Notes", type: "textarea" },
        ]}
        columns={[
          { label: "Vehicle", render: (r) => <span className="font-medium">{r.model_year} {r.make} {r.model} {r.trim}</span> },
          { label: "MSRP", render: (r) => money(r.msrp), className: "num text-right" },
          { label: "Invoice", render: (r) => money(r.invoice), className: "num text-right" },
          { label: "Target", render: (r) => money(r.target_price), className: "num text-right" },
          { label: "Profit", render: (r) => money(r.broker_fee), className: "num text-right" },
          { label: "Updated", render: (r) => date(r.updated_at) },
        ]}
      />
    </div>
  );
}
