import { useQuery } from "@tanstack/react-query";
import { Calculator } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CrudPage } from "../components/CrudPage";
import { UploadButton } from "../components/UploadButton";
import { Badge, Empty, Input, PageHeader, Select, Spinner, Tabs } from "../components/ui";
import { api } from "../lib/api";
import { money } from "../lib/format";

type Listing = { id: number; vin: string; stock_number: string; condition: string; model_year: number; make: string; model: string; trim: string; exterior_color: string; miles: number; msrp: number | null; price: number | null; photo_url: string; dealership_name: string };

function Search() {
  const [f, setF] = useState({ make: "", model: "", condition: "", max_price: "", q: "" });
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
  const list = useQuery({ queryKey: ["inventory", qs], queryFn: () => api<{ items: Listing[]; total: number }>(`/inventory/search?limit=100&${qs}`) });
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Input label="Make" value={f.make} onChange={(e) => setF({ ...f, make: e.target.value })} />
        <Input label="Model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} />
        <Select label="Condition" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>
          <option value="">Any</option><option value="new">New</option><option value="used">Used</option>
        </Select>
        <Input label="Max price" type="number" value={f.max_price} onChange={(e) => setF({ ...f, max_price: e.target.value })} />
        <Input label="VIN or stock" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <UploadButton path="/inventory/upload" label="Upload inventory CSV" invalidate="inventory" />
      </div>
      <p className="mb-3 text-xs text-slate-600">CSV columns: vin, stock_number, condition, model_year, make, model, trim, exterior_color, interior_color, miles, msrp, price, photo_url, dealer. Rows are matched by VIN.</p>
      {list.isLoading ? (
        <Spinner />
      ) : !list.data?.items.length ? (
        <Empty title="No vehicles match">Upload a dealer inventory CSV to get started.</Empty>
      ) : (
        <>
          <p className="mb-2 text-sm text-slate-700">{list.data.total} vehicles</p>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.data.items.map((l) => (
              <li key={l.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                {l.photo_url && <img src={l.photo_url} alt={`${l.model_year} ${l.make} ${l.model}`} className="mb-3 aspect-video w-full rounded-lg bg-slate-100 object-cover" loading="lazy" />}
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-slate-900">{l.model_year} {l.make} {l.model}</p>
                  <Badge tone={l.condition === "new" ? "teal" : "slate"}>{l.condition}</Badge>
                </div>
                <p className="text-sm text-slate-700">{l.trim}{l.exterior_color ? `, ${l.exterior_color}` : ""}{l.condition === "used" ? `, ${l.miles.toLocaleString()} mi` : ""}</p>
                <p className="mt-1 text-xs text-slate-600">{l.dealership_name}{l.stock_number ? `, stock ${l.stock_number}` : ""}, VIN {l.vin}</p>
                <div className="mt-3 flex items-end justify-between">
                  <div className="num">
                    {l.msrp && <p className="text-xs text-slate-600">MSRP {money(l.msrp)}</p>}
                    <p className="text-lg font-semibold">{money(l.price)}</p>
                  </div>
                  <Link to={`/calculate?listing=${l.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-strong">
                    <Calculator size={16} aria-hidden="true" /> Desk it
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default function Inventory() {
  const [tab, setTab] = useState<"search" | "dealers">("search");
  return (
    <div>
      <PageHeader title="Inventory" subtitle="Dealer stock. Click Desk it to load a vehicle into the calculator with MSRP filled." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "search", label: "Vehicles" }, { id: "dealers", label: "Dealerships" }]} />
      {tab === "search" ? (
        <Search />
      ) : (
        <CrudPage<any>
          endpoint="/inventory/dealerships"
          queryKey="dealerships"
          itemLabel="dealership"
          fields={[
            { name: "name", label: "Name", required: true },
            { name: "contact_name", label: "Contact" },
            { name: "phone", label: "Phone" },
            { name: "website", label: "Website" },
            { name: "address", label: "Address" },
            { name: "city", label: "City" },
            { name: "state", label: "State" },
            { name: "zipcode", label: "ZIP" },
          ]}
          columns={[
            { label: "Dealership", render: (r) => <span className="font-medium">{r.name}</span> },
            { label: "Contact", render: (r) => [r.contact_name, r.phone].filter(Boolean).join(", ") },
            { label: "Location", render: (r) => [r.city, r.state].filter(Boolean).join(", ") },
          ]}
        />
      )}
    </div>
  );
}
