import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  BookmarkCheck,
  Building2,
  Car,
  ChevronDown,
  Filter,
  LayoutGrid,
  List,
  MapPin,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CrudPage } from "../components/CrudPage";
import { UploadButton } from "../components/UploadButton";
import { Badge, Button, Empty, IconButton, Modal, PageHeader, Segmented, Spinner, cx, fieldBase } from "../components/ui";
import { api } from "../lib/api";
import { money0 } from "../lib/format";

type Listing = {
  id: number; vin: string; stock_number: string; condition: "new" | "used" | "certified"; availability: "on_lot" | "in_transit" | "build";
  model_year: number; make: string; model: string; trim: string; drivetrain: string; seats: number | null;
  exterior_color: string; interior_color: string; miles: number; msrp: number | null; price: number | null; photo_url: string;
  dealership_id: number | null; dealership_name: string; dealer_city: string; dealer_state: string; dealer_saved: boolean; distance_miles: number | null;
};
type FacetRow = { value: string; count: number };
type SearchResult = {
  items: Listing[]; total: number; facets: Record<FacetKey, FacetRow[]>;
  saved_dealers: { id: number; name: string; city: string; state: string }[];
  area: { zipcode: string; city: string; state: string } | null; unlocated: number;
};
type FacetKey = "availability" | "condition" | "model_year" | "seats" | "trim" | "drivetrain" | "exterior_color" | "interior_color";

const FACETS: { key: FacetKey; label: string }[] = [
  { key: "availability", label: "Availability" },
  { key: "condition", label: "New or used" },
  { key: "model_year", label: "Year" },
  { key: "seats", label: "Seats" },
  { key: "trim", label: "Trim" },
  { key: "drivetrain", label: "Drivetrain" },
  { key: "exterior_color", label: "Exterior color" },
  { key: "interior_color", label: "Interior color" },
];
const VALUE_LABEL: Partial<Record<FacetKey, Record<string, string>>> = {
  availability: { on_lot: "On lot", in_transit: "In transit", build: "In build" },
  condition: { new: "New", used: "Used", certified: "Certified" },
};
const AVAIL_TONE: Record<Listing["availability"], string> = {
  on_lot: "bg-ok-strong text-snow",
  in_transit: "bg-warn-strong text-ink",
  build: "bg-info-strong text-snow",
};
const SWATCH: Record<string, string> = {
  black: "#111827", white: "#f8fafc", gray: "#7b8594", grey: "#7b8594", silver: "#c3c9d2", blue: "#2f5fd0", red: "#c62828",
  green: "#2e7d4f", beige: "#d8c7a3", brown: "#7a5236", orange: "#ea7a1a", yellow: "#e8c21b", gold: "#c9a23f", tan: "#c8a97e",
};
const SORTS = [
  { id: "recent", label: "Recently added" },
  { id: "price_asc", label: "Price, low to high" },
  { id: "price_desc", label: "Price, high to low" },
  { id: "year_desc", label: "Newest model year" },
  { id: "distance", label: "Nearest first" },
];
const PAGE = 24;

const label = (k: FacetKey, v: string) => VALUE_LABEL[k]?.[v] ?? (k === "seats" ? `${v} seats` : v);
const emptyFilters = (): Record<FacetKey, string[]> => ({ availability: [], condition: [], model_year: [], seats: [], trim: [], drivetrain: [], exterior_color: [], interior_color: [] });

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function FacetGroup({ k, title, rows, picked, onToggle }: { k: FacetKey; title: string; rows: FacetRow[]; picked: string[]; onToggle: (v: string) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length && !picked.length) return null;
  const max = Math.max(1, ...rows.map((r) => r.count));
  // Keep picked values visible even when another filter leaves them at zero
  const merged = [...rows, ...picked.filter((p) => !rows.some((r) => r.value === p)).map((value) => ({ value, count: 0 }))];
  const shown = all ? merged : merged.slice(0, 6);
  return (
    <fieldset className="rounded-xl border border-line bg-surface p-3 shadow-card">
      <legend className="sr-only">{title}</legend>
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fg" aria-hidden="true">{title}</p>
      <ul className="space-y-1">
        {shown.map((r) => {
          const on = picked.includes(r.value);
          const swatch = (k === "exterior_color" || k === "interior_color") && SWATCH[r.value.toLowerCase()];
          return (
            <li key={r.value}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(r.value)}
                className={cx("relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-md px-2.5 py-1.5 text-left text-sm transition-colors", on ? "bg-accent-soft font-semibold text-accent-fg ring-1 ring-accent" : "text-fg hover:bg-surface-3")}
              >
                {!on && <span className="absolute inset-y-0 left-0 bg-surface-3" style={{ width: `${(r.count / max) * 100}%` }} aria-hidden="true" />}
                <span className="relative flex min-w-0 items-center gap-2">
                  {swatch && <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-line-strong" style={{ background: swatch }} aria-hidden="true" />}
                  <span className="truncate">{label(k, r.value)}</span>
                </span>
                <span className="num relative shrink-0 text-xs font-semibold text-muted">{r.count.toLocaleString()}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {merged.length > 6 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-1.5 inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-accent-fg hover:underline" aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${merged.length}`}
          <ChevronDown size={14} className={cx("transition-transform", all && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </fieldset>
  );
}

function SavedDealers({ dealers, focus, onFocus, onUnsave, onManage }: {
  dealers: SearchResult["saved_dealers"]; focus: number | null; onFocus: (id: number | null) => void; onUnsave: (id: number) => void; onManage: () => void;
}) {
  return (
    <section aria-label="Saved dealers" className="rounded-xl border border-line bg-surface shadow-card">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <BookmarkCheck size={16} className="text-accent-fg" aria-hidden="true" />
        <h2 className="text-sm font-bold text-fg">Saved dealers</h2>
        <span className="num rounded-full bg-surface-3 px-2 text-xs font-semibold text-fg-2">{dealers.length}</span>
        <IconButton label="Manage dealerships" icon={Settings2} className="ml-auto h-8 w-8" onClick={onManage} />
      </header>
      {dealers.length ? (
        <ul className="scroll-thin max-h-[28rem] divide-y divide-line overflow-y-auto">
          {dealers.map((d) => {
            const on = focus === d.id;
            return (
              <li key={d.id} className={cx("flex items-center gap-1 px-2 py-1.5", on && "bg-accent-soft")}>
                <button type="button" aria-pressed={on} onClick={() => onFocus(on ? null : d.id)} className="min-w-0 flex-1 rounded-md px-1.5 py-1 text-left hover:bg-surface-3" title={on ? "Show all dealers" : "Show only this dealer"}>
                  <span className={cx("block truncate text-sm font-semibold", on ? "text-accent-fg" : "text-fg")}>{d.name}</span>
                  <span className="block truncate text-xs text-muted">{[d.city, d.state].filter(Boolean).join(", ") || "No location"}</span>
                </button>
                <IconButton label={`Remove ${d.name} from saved dealers`} icon={X} size={16} className="h-8 w-8" onClick={() => onUnsave(d.id)} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 py-4 text-sm text-muted">No saved dealers yet. Use the bookmark on a vehicle to save its dealer.</p>
      )}
    </section>
  );
}

function VehicleImage({ l, className }: { l: Listing; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (l.photo_url && !failed) {
    return <img src={l.photo_url} alt={`${l.model_year} ${l.make} ${l.model}`} loading="lazy" onError={() => setFailed(true)} className={cx("h-full w-full bg-surface-3 object-cover", className)} />;
  }
  return (
    <div className={cx("flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-surface-3 to-surface-2 text-faint", className)}>
      <Car size={40} strokeWidth={1.5} aria-hidden="true" />
      <span className="text-xs font-semibold text-muted">Photo not available</span>
    </div>
  );
}

function AvailabilityTag({ a }: { a: Listing["availability"] }) {
  return <span className={cx("rounded-md px-2 py-0.5 text-xs font-bold shadow-card", AVAIL_TONE[a])}>{VALUE_LABEL.availability![a]}</span>;
}

function DealerLine({ l, onSave }: { l: Listing; onSave: (l: Listing) => void }) {
  return (
    <div className="flex items-center gap-1.5 text-sm text-fg-2">
      <Building2 size={15} className="shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 truncate" title={l.dealership_name}>{l.dealership_name || "No dealer"}</span>
      {l.distance_miles !== null && <span className="num shrink-0 text-xs text-muted">{Math.round(l.distance_miles)} mi</span>}
      {l.dealership_id && (
        <button
          type="button"
          aria-pressed={l.dealer_saved}
          aria-label={l.dealer_saved ? `Remove ${l.dealership_name} from saved dealers` : `Save ${l.dealership_name}`}
          title={l.dealer_saved ? "Saved dealer" : "Save this dealer"}
          onClick={() => onSave(l)}
          className={cx("ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-surface-3", l.dealer_saved ? "text-accent-fg" : "text-muted")}
        >
          {l.dealer_saved ? <BookmarkCheck size={17} aria-hidden="true" /> : <Bookmark size={17} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

function subtitle(l: Listing) {
  const parts = [l.trim, l.drivetrain && !l.trim.toUpperCase().includes(l.drivetrain.toUpperCase()) ? l.drivetrain : ""].filter(Boolean);
  if (l.condition !== "new" && l.miles) parts.push(`${l.miles.toLocaleString()} mi`);
  return parts.join(", ");
}

function VehicleCard({ l, onSave }: { l: Listing; onSave: (l: Listing) => void }) {
  const showPrice = l.price && l.msrp && Math.abs(l.price - l.msrp) >= 1;
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-shadow hover:shadow-pop">
      <div className="relative aspect-[16/10]">
        <VehicleImage l={l} />
        <div className="absolute left-2.5 top-2.5 flex gap-1.5">
          <AvailabilityTag a={l.availability} />
          {l.condition !== "new" && <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-bold text-fg shadow-card">{VALUE_LABEL.condition![l.condition]}</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="num text-xs font-semibold text-muted">{l.model_year}</p>
        <h3 className="text-lg font-bold leading-tight text-fg">{l.make} {l.model}</h3>
        <p className="mt-0.5 truncate text-sm text-fg-2">{subtitle(l) || " "}</p>
        <div className="mt-3 space-y-1.5 border-t border-line pt-3">
          <p className="truncate font-mono text-xs text-muted">VIN {l.vin}</p>
          <DealerLine l={l} onSave={onSave} />
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <div className="num min-w-0">
            <p className="text-xl font-bold text-fg">{money0(l.msrp ?? l.price)}</p>
            <p className="text-xs text-muted">{l.msrp ? "MSRP" : "Price"}{showPrice ? `, dealer price ${money0(l.price)}` : ""}</p>
          </div>
          <Link to={`/calculate?listing=${l.id}`} className="inline-flex h-10 shrink-0 items-center rounded-lg bg-accent-strong px-4 text-sm font-semibold text-snow shadow-card hover:bg-accent-deep" aria-label={`Select ${l.model_year} ${l.make} ${l.model} and open the calculator`}>
            Select
          </Link>
        </div>
      </div>
    </li>
  );
}

function VehicleRow({ l, onSave }: { l: Listing; onSave: (l: Listing) => void }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 shadow-card sm:flex-row sm:items-center">
      <div className="relative h-36 w-full shrink-0 overflow-hidden rounded-lg sm:h-24 sm:w-36">
        <VehicleImage l={l} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <AvailabilityTag a={l.availability} />
          {l.condition !== "new" && <Badge>{VALUE_LABEL.condition![l.condition]}</Badge>}
        </div>
        <h3 className="mt-1 truncate font-bold text-fg">{l.model_year} {l.make} {l.model}</h3>
        <p className="truncate text-sm text-fg-2">{subtitle(l)}</p>
        <p className="truncate font-mono text-xs text-muted">VIN {l.vin}</p>
      </div>
      <div className="w-full min-w-0 sm:w-56"><DealerLine l={l} onSave={onSave} /></div>
      <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
        <p className="num text-lg font-bold text-fg">{money0(l.msrp ?? l.price)}</p>
        <Link to={`/calculate?listing=${l.id}`} className="inline-flex h-9 items-center rounded-lg bg-accent-strong px-4 text-sm font-semibold text-snow hover:bg-accent-deep">Select</Link>
      </div>
    </li>
  );
}

export default function Inventory() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recent");
  const [filters, setFilters] = useState(emptyFilters);
  const [scope, setScope] = useState<"all" | "saved">("all");
  const [dealer, setDealer] = useState<number | null>(null);
  const [zip, setZip] = useState("");
  const [radius, setRadius] = useState("150");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [limit, setLimit] = useState(PAGE);
  const [drawer, setDrawer] = useState(false);
  const [manage, setManage] = useState(false);
  const dq = useDebounced(q);
  const dzip = useDebounced(zip);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ sort, dealers: scope, limit: String(limit) });
    if (dq.trim()) p.set("q", dq.trim());
    if (dealer) p.set("dealership_id", String(dealer));
    if (dzip.length === 5) { p.set("zip", dzip); p.set("radius", radius); }
    for (const [k, vals] of Object.entries(filters)) for (const v of vals) p.append(k, v);
    return p.toString();
  }, [sort, scope, limit, dq, dealer, dzip, radius, filters]);

  const res = useQuery({ queryKey: ["inventory", qs], queryFn: () => api<SearchResult>(`/inventory/search?${qs}`), placeholderData: keepPreviousData });
  useEffect(() => setLimit(PAGE), [sort, scope, dq, dealer, dzip, radius, filters]);

  const saveDealer = useMutation({
    mutationFn: ({ id, saved }: { id: number; saved: boolean }) => api(`/inventory/dealerships/${id}`, { method: "PATCH", body: { is_saved: saved } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inventory"] }),
  });
  const toggle = (k: FacetKey) => (v: string) => setFilters((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }));
  const active = Object.entries(filters).flatMap(([k, vals]) => vals.map((v) => [k as FacetKey, v] as const));
  const data = res.data;

  const filterPanel = (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-fg"><Filter size={16} aria-hidden="true" /> Filters</h2>
        {active.length > 0 && <button type="button" onClick={() => setFilters(emptyFilters())} className="text-xs font-semibold text-accent-fg hover:underline">Clear all</button>}
      </div>
      {data ? FACETS.map((f) => <FacetGroup key={f.key} k={f.key} title={f.label} rows={data.facets[f.key] ?? []} picked={filters[f.key]} onToggle={toggle(f.key)} />) : <Spinner />}
    </div>
  );
  const saved = (
    <SavedDealers
      dealers={data?.saved_dealers ?? []}
      focus={dealer}
      onFocus={setDealer}
      onUnsave={(id) => { if (dealer === id) setDealer(null); saveDealer.mutate({ id, saved: false }); }}
      onManage={() => setManage(true)}
    />
  );

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Search dealer stock, then select a vehicle to desk it with the price filled in."
        actions={
          <>
            <UploadButton path="/inventory/upload" label="Upload CSV" invalidate="inventory" />
            <Button variant="secondary" onClick={() => setManage(true)}><Building2 size={16} aria-hidden="true" /> Dealerships</Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input aria-label="Search inventory" placeholder="Search year, make, model or VIN" value={q} onChange={(e) => setQ(e.target.value)} className={cx(fieldBase, "h-11 pl-11 text-base")} />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)} aria-label={`Filters${active.length ? `, ${active.length} on` : ""}`}>
            <Filter size={16} aria-hidden="true" /> Filters {active.length > 0 && <span className="num rounded-full bg-accent-strong px-1.5 text-xs text-snow">{active.length}</span>}
          </Button>
          <label className="sr-only" htmlFor="inv-sort">Sort by</label>
          <select id="inv-sort" value={sort} onChange={(e) => setSort(e.target.value)} className={cx(fieldBase, "h-11 w-auto cursor-pointer pr-8")}>
            {SORTS.map((s) => <option key={s.id} value={s.id} disabled={s.id === "distance" && dzip.length !== 5}>{s.label}</option>)}
          </select>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)] 2xl:grid-cols-[250px_minmax(0,1fr)_270px]">
        <aside aria-label="Filters" className="hidden space-y-4 lg:block">
          {filterPanel}
          <div className="2xl:hidden">{saved}</div>
        </aside>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
              <MapPin size={16} className="text-muted" aria-hidden="true" />
              <span>Within</span>
              <select aria-label="Distance in miles" value={radius} onChange={(e) => setRadius(e.target.value)} disabled={zip.length !== 5} className={cx(fieldBase, "num h-9 w-auto cursor-pointer pr-8")}>
                {["25", "50", "100", "150", "250", "500"].map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <span>miles of</span>
              <input aria-label="ZIP code" placeholder="ZIP" inputMode="numeric" maxLength={5} value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))} className={cx(fieldBase, "num h-9 w-24")} />
            </div>
            <Segmented size="sm" label="Dealers" value={scope} onChange={setScope} options={[{ id: "saved", label: "My dealers" }, { id: "all", label: "All dealers" }]} />
            <div className="ml-auto flex items-center gap-2">
              <span className="num text-sm text-muted" role="status">{data ? `${data.total.toLocaleString()} results` : ""}</span>
              <Segmented
                size="sm"
                label="Layout"
                value={view}
                onChange={setView}
                options={[
                  { id: "grid", label: <><LayoutGrid size={16} aria-hidden="true" /><span className="sr-only">Grid</span></> },
                  { id: "list", label: <><List size={16} aria-hidden="true" /><span className="sr-only">List</span></> },
                ]}
              />
            </div>
          </div>

          {(active.length > 0 || dealer || data?.area) && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {data?.area && <Badge tone="teal">Near {data.area.city}, {data.area.state}</Badge>}
              {dealer && (
                <button type="button" onClick={() => setDealer(null)} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-fg hover:bg-accent/20">
                  {data?.saved_dealers.find((d) => d.id === dealer)?.name ?? "One dealer"} <X size={12} aria-hidden="true" /><span className="sr-only">remove</span>
                </button>
              )}
              {active.map(([k, v]) => (
                <button key={`${k}-${v}`} type="button" onClick={() => toggle(k)(v)} className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2.5 py-1 text-xs font-semibold text-fg-2 hover:bg-line">
                  {label(k, v)} <X size={12} aria-hidden="true" /><span className="sr-only">remove filter</span>
                </button>
              ))}
            </div>
          )}
          {!!data?.unlocated && <p className="mb-3 rounded-lg bg-surface-3 px-3 py-2 text-xs text-fg-2">{data.unlocated} vehicles are from dealers without a ZIP code, so they are left out of the distance search. Add ZIP codes under Dealerships.</p>}

          {res.isLoading ? (
            <Spinner />
          ) : !data?.items.length ? (
            <Empty title="No vehicles match" icon={Car}>
              {active.length || dq || dealer || scope === "saved" || dzip ? "Try removing a filter or widening the distance." : "Upload a dealer inventory CSV to get started."}
            </Empty>
          ) : (
            <>
              <h2 className="sr-only">Vehicles</h2>
              <ul className={cx(view === "grid" ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" : "space-y-3", res.isFetching && "opacity-70 transition-opacity")}>
                {data.items.map((l) => view === "grid" ? <VehicleCard key={l.id} l={l} onSave={(x) => saveDealer.mutate({ id: x.dealership_id!, saved: !x.dealer_saved })} /> : <VehicleRow key={l.id} l={l} onSave={(x) => saveDealer.mutate({ id: x.dealership_id!, saved: !x.dealer_saved })} />)}
              </ul>
              {data.items.length < data.total && (
                <div className="mt-5 flex justify-center">
                  <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)} disabled={res.isFetching}>Show more, {(data.total - data.items.length).toLocaleString()} left</Button>
                </div>
              )}
            </>
          )}
        </div>

        <aside aria-label="Saved dealers" className="hidden 2xl:block">{saved}</aside>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Filters">
          <div className="absolute inset-0 bg-ink/60" onClick={() => setDrawer(false)} aria-hidden="true" />
          <div className="scroll-thin absolute inset-y-0 right-0 flex w-[22rem] max-w-[92vw] flex-col overflow-y-auto bg-canvas p-4 shadow-pop">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-base font-bold text-fg">Filters</p>
              <IconButton label="Close filters" icon={X} onClick={() => setDrawer(false)} />
            </div>
            {filterPanel}
            <div className="mt-4">{saved}</div>
            <div className="sticky bottom-0 -mx-4 mt-4 border-t border-line bg-canvas px-4 pt-3">
              <Button className="w-full" onClick={() => setDrawer(false)}>Show {data?.total.toLocaleString() ?? ""} results</Button>
            </div>
          </div>
        </div>
      )}

      <Modal open={manage} onClose={() => { setManage(false); qc.invalidateQueries({ queryKey: ["inventory"] }); }} title="Dealerships" wide>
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
            { name: "zipcode", label: "ZIP", hint: "Used for distance search" },
            { name: "is_saved", label: "Saved dealer", type: "checkbox" },
          ]}
          columns={[
            { label: "Dealership", render: (r) => <span className="font-semibold">{r.name} {r.is_saved && <Badge tone="teal">Saved</Badge>}</span> },
            { label: "Contact", render: (r) => [r.contact_name, r.phone].filter(Boolean).join(", ") },
            { label: "Location", render: (r) => [r.city, r.state, r.zipcode].filter(Boolean).join(", ") },
          ]}
        />
        <p className="mt-3 text-xs text-muted">Inventory CSV columns: vin, stock_number, condition (new, used, certified), availability (on lot, in transit, build), model_year, make, model, trim, drivetrain, seats, exterior_color, interior_color, miles, msrp, price, photo_url, dealer, dealer_zip. Rows are matched by VIN.</p>
      </Modal>
    </div>
  );
}
