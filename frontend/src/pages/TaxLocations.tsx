import { CrudPage } from "../components/CrudPage";
import { DataBar } from "../components/SectionNav";
import { Badge, PageHeader } from "../components/ui";
import { money, pct } from "../lib/format";

const METHODS = [
  { value: "monthly", label: "Tax each monthly payment" },
  { value: "upfront_payments", label: "Tax total of payments upfront" },
  { value: "upfront_price", label: "Tax selling price upfront" },
];

export default function TaxLocations() {
  return (
    <div>
      <DataBar />
      <PageHeader title="Tax locations" subtitle="Saved tax rates and fees by customer location. Verify rates with the state before quoting." />
      <CrudPage<any>
        endpoint="/tax-locations"
        queryKey="tax-locations"
        itemLabel="location"
        defaults={{ lease_tax_method: "monthly", tax_rebates: true, trade_tax_credit: false, doc_fee: 0, registration_fee: 0, other_fees: 0 }}
        fields={[
          { name: "name", label: "Name", required: true },
          { name: "zipcode", label: "ZIP", required: true },
          { name: "state", label: "State (2 letters)", required: true },
          { name: "tax_rate", label: "Sales tax %", type: "number", step: "0.001", required: true },
          { name: "lease_tax_method", label: "Lease tax method", type: "select", options: METHODS },
          { name: "doc_fee", label: "Doc fee", type: "number" },
          { name: "registration_fee", label: "Registration estimate", type: "number" },
          { name: "other_fees", label: "Other fees", type: "number" },
          { name: "tax_rebates", label: "Rebates are taxed", type: "checkbox" },
          { name: "trade_tax_credit", label: "Trade in reduces taxable price", type: "checkbox" },
          { name: "is_default", label: "Default location", type: "checkbox" },
        ]}
        columns={[
          { label: "Location", render: (r) => <span className="font-medium">{r.name} {r.is_default && <Badge tone="teal">Default</Badge>}</span> },
          { label: "ZIP", render: (r) => `${r.zipcode}, ${r.state}` },
          { label: "Tax", render: (r) => pct(r.tax_rate), className: "num text-right" },
          { label: "Method", render: (r) => METHODS.find((m) => m.value === r.lease_tax_method)?.label },
          { label: "Fees", render: (r) => money(r.doc_fee + r.registration_fee + r.other_fees), className: "num text-right" },
        ]}
      />
    </div>
  );
}
