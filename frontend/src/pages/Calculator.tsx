import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Car,
  Check,
  ChevronDown,
  ClipboardCopy,
  FileText,
  Info,
  MapPin,
  RotateCcw,
  Save,
  ScanLine,
  Search,
  SlidersHorizontal,
  Tag,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PersonPicker } from "../components/PersonPicker";
import { Badge, Button, Card, Checkbox, Chip, Empty, ErrorText, Input, Modal, MoneyInput, PageHeader, Segmented, Spinner, cx, fieldBase } from "../components/ui";
import { api, type Page } from "../lib/api";
import { money, money0, vehicleName } from "../lib/format";
import type { DealType, DeskOption, DeskResponse, Person } from "../lib/types";

const LEASE_TERMS = [24, 27, 30, 33, 36, 39, 42, 48];
const FINANCE_TERMS = [36, 48, 60, 72, 84];
const MILEAGES = [7500, 10000, 12000, 15000];
const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 12 }, (_, i) => THIS_YEAR + 1 - i);
const DEAL_LABEL: Record<DealType, string> = { lease: "Lease", finance: "Finance", cash: "Cash" };
const METHOD_LABEL: Record<string, string> = { monthly: "Tax on each payment", upfront_payments: "Tax on all payments, upfront", upfront_price: "Tax on the price, upfront" };

type Form = Record<string, string>;
const EMPTY: Form = {
  model_year: String(THIS_YEAR), make: "", model: "", trim: "", vin: "",
  msrp: "", invoice: "", cost: "", profit: "", selling_price: "", broker_fee: "",
  cash_down: "0", target_das: "", trade_allowance: "", trade_payoff: "", addons: "",
  doc_fee: "", registration_fee: "", other_fees: "", tax_rate: "",
  mf_markup: "", mf_override: "", residual_override: "", rate_markup: "", apr_override: "", custom_rebate: "",
};

type TaxLocation = { id: number; name: string; zipcode: string; state: string; tax_rate: number; lease_tax_method: string; doc_fee: number; registration_fee: number; is_default: boolean };
type ListingHit = { id: number; vin: string; model_year: number; make: string; model: string; trim: string; msrp: number | null; price: number | null; condition: string; dealership_name: string };

const num = (s: string | undefined) => (s === undefined || s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s));
const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(Math.round(n * 100) / 100));

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Text input with suggestions, drawn to look like a select */
function ComboInput({ label, list, options, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; list: string; options: string[] }) {
  return (
    <div className="relative">
      <input aria-label={label} placeholder={label} list={list} autoComplete="off" {...props} className={cx(fieldBase, "pr-9")} />
      <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
      <datalist id={list}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </div>
  );
}

/** Search the org's inventory and load a vehicle */
function ListingPicker({ onPick }: { onPick: (l: ListingHit) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const deb = useDebounced(q, 250);
  const ref = useRef<HTMLDivElement>(null);
  const res = useQuery({
    queryKey: ["listing-pick", deb],
    queryFn: () => api<{ items: ListingHit[]; total: number }>(`/inventory/search?limit=8&q=${encodeURIComponent(deb)}`),
    enabled: open && deb.trim().length >= 2,
  });
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div ref={ref} className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input
        aria-label="Search your inventory"
        placeholder="Search your inventory"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        autoComplete="off"
        className={cx(fieldBase, "pl-9")}
      />
      {open && deb.trim().length >= 2 && (
        <ul className="scroll-thin absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop">
          {res.isLoading ? (
            <li className="px-3 py-2 text-sm text-muted">Searching</li>
          ) : res.data?.items.length ? (
            res.data.items.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => { onPick(l); setQ(""); setOpen(false); }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-fg">{l.model_year} {l.make} {l.model} {l.trim}</span>
                    <span className="block truncate text-xs text-muted">{l.dealership_name || "No dealer"}, VIN {l.vin}</span>
                  </span>
                  <span className="num shrink-0 text-sm font-semibold text-fg">{money0(l.msrp ?? l.price)}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm text-muted">No vehicles match.</li>
          )}
        </ul>
      )}
    </div>
  );
}

function PriceRow({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9.5rem)] items-center gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg-2">{label}</p>
        {hint}
      </div>
      {children}
    </div>
  );
}

function Field2({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-fg-2">{label}</p>
      {children}
    </div>
  );
}

function TermChips({ all, value, onChange, label }: { all: number[]; value: number[]; onChange: (v: number[]) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-semibold text-fg-2">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {all.map((t) => {
          const on = value.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              aria-label={`${t} months`}
              onClick={() => onChange(on ? value.filter((x) => x !== t) : [...value, t].sort((a, b) => a - b))}
              className={cx("num h-8 min-w-11 rounded-lg px-2 text-sm font-semibold ring-1", on ? "bg-accent-strong text-snow ring-accent-strong" : "bg-surface text-fg-2 ring-line-strong hover:bg-surface-2")}
            >
              {t}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function optionText(vehicle: string, o: DeskOption) {
  const lines = [vehicle];
  if (o.deal_type === "lease") lines.push(`Lease: ${money(o.monthly_payment)}/mo for ${o.term} months, ${o.annual_miles?.toLocaleString()} mi/yr`, `Due at signing: ${money(o.due_at_signing)}`, `Lender: ${o.lender_name}`);
  else if (o.deal_type === "finance") lines.push(`Finance: ${money(o.monthly_payment)}/mo for ${o.term} months at ${o.apr}% APR`, `Down payment: ${money(o.due_at_signing)}`, `Lender: ${o.lender_name}`);
  else lines.push(`Cash: ${money(o.result.out_the_door)} out the door`);
  if (o.rebates.length) lines.push(`Includes rebates: ${o.rebates.map((r) => `${r.name} ${money(r.amount)}`).join(", ")}`);
  return lines.join("\n");
}

function PaymentGrid({ options, selected, onSelect }: { options: DeskOption[]; selected: DeskOption | null; onSelect: (o: DeskOption) => void }) {
  const terms = [...new Set(options.map((o) => o.term))].sort((a, b) => a - b);
  const lenders = [...new Set(options.map((o) => o.lender_name))];
  const best: Record<number, number> = {};
  for (const o of options) best[o.term] = Math.min(best[o.term] ?? Infinity, o.monthly_payment);
  const cell = (o: DeskOption, compact = false) => {
    const isSel = selected === o;
    const isBest = o.monthly_payment === best[o.term];
    return (
      <button
        type="button"
        onClick={() => onSelect(o)}
        aria-pressed={isSel}
        className={cx(
          "num relative w-full rounded-lg px-2.5 py-2 text-right ring-1 transition-colors",
          compact && "text-left",
          isSel ? "bg-accent-strong text-snow ring-accent-strong" : isBest ? "bg-accent-soft text-accent-fg ring-accent/40 hover:bg-accent/20" : "bg-surface text-fg ring-line hover:bg-surface-2",
        )}
      >
        <span className="sr-only">{o.lender_name}, {compact ? "" : `${o.term} months, `}</span>
        {compact && <span className={cx("block text-xs font-semibold", isSel ? "text-snow/90" : "text-muted")}>{o.term} months</span>}
        <span className="block text-base font-bold">{money0(o.monthly_payment)}</span>
        <span className={cx("block text-xs", isSel ? "text-snow/90" : "text-muted")}>{money0(o.due_at_signing)} due</span>
        {isBest && <span className="sr-only">, lowest for this term</span>}
      </button>
    );
  };
  return (
    <>
      <div className="relative hidden sm:block">
        <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
          <caption className="sr-only">Monthly payment by lender and term. The lowest payment for each term is highlighted.</caption>
          <thead>
            <tr className="text-xs font-semibold uppercase tracking-wider text-muted">
              <th scope="col" className="w-36 px-2 py-1 text-left">Lender</th>
              {terms.map((t) => <th key={t} scope="col" className="num px-2 py-1 text-right">{t} mo</th>)}
            </tr>
          </thead>
          <tbody>
            {lenders.map((l) => (
              <tr key={l}>
                <th scope="row" className="truncate px-2 text-left font-semibold text-fg" title={l}>{l}</th>
                {terms.map((t) => {
                  const o = options.find((x) => x.lender_name === l && x.term === t);
                  return <td key={t}>{o ? cell(o) : <span className="block px-2 text-right text-muted">None</span>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-4 sm:hidden">
        {lenders.map((l) => (
          <li key={l}>
            <p className="mb-1.5 text-sm font-semibold text-fg">{l}</p>
            <div className="grid grid-cols-2 gap-2">
              {options.filter((o) => o.lender_name === l).sort((a, b) => a.term - b.term).map((o) => <div key={o.term}>{cell(o, true)}</div>)}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Row({ k, v, strong }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 text-sm">
      <dt className="text-muted">{k}</dt>
      <dd className={cx("num text-right", strong ? "font-bold text-fg" : "text-fg")}>{v}</dd>
    </div>
  );
}

function OptionDetail({ o, showProfit }: { o: DeskOption; showProfit: boolean }) {
  const r = o.result;
  const p = o.profit as DeskOption["profit"] & { markup?: number | null };
  const yours = (p.markup ?? 0) + (p.broker_fee ?? 0) + (p.reserve_estimate ?? 0);
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{DEAL_LABEL[o.deal_type]}{o.deal_type !== "cash" ? `, ${o.term} months` : ""}</p>
      <p className="num mt-1 text-4xl font-bold tracking-tight text-fg">
        {o.deal_type === "cash" ? money0(r.out_the_door) : money(o.monthly_payment)}
        {o.deal_type !== "cash" && <span className="ml-1 text-base font-semibold text-muted">/mo</span>}
      </p>
      <p className="mt-1 text-sm text-fg-2">{o.deal_type === "cash" ? "Out the door" : `${o.lender_name}${o.program_code ? `, program ${o.program_code}` : ""}`}</p>
      {o.residual_estimated && (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> Residual estimated from another mileage tier. Confirm it with the lender.</p>
      )}
      <dl className="mt-3 divide-y divide-line">
        {o.deal_type !== "cash" && <Row k={o.deal_type === "finance" ? "Down payment" : "Due at signing"} v={money(o.due_at_signing)} strong />}
        {o.deal_type === "lease" && (
          <>
            <Row k="Money factor" v={`${o.money_factor?.toFixed(5)} (${o.apr}% APR)`} />
            <Row k="Residual" v={`${o.residual_pct}%, ${money0(r.residual_value)}`} />
            <Row k="Adjusted cap cost" v={money(r.adjusted_cap_cost)} />
            <Row k="Depreciation" v={money(r.depreciation)} />
            <Row k="Rent charge" v={money(r.rent_charge)} />
            <Row k="Monthly tax" v={money(r.monthly_tax)} />
            <Row k="Acquisition fee" v={money(o.acquisition_fee)} />
            {o.cash_down !== undefined && o.cash_down < 0 && <Row k="Rolled into the lease" v={money(-o.cash_down)} />}
            <Row k="Total lease cost" v={money(r.total_lease_cost)} />
          </>
        )}
        {o.deal_type === "finance" && (
          <>
            <Row k="APR" v={`${o.apr}%`} />
            <Row k="Amount financed" v={money(r.amount_financed)} />
            <Row k="Sales tax" v={money(r.sales_tax)} />
            <Row k="Total interest" v={money(r.total_interest)} />
            <Row k="Out the door" v={money(r.out_the_door)} />
          </>
        )}
        {o.deal_type === "cash" && <Row k="Sales tax" v={money(r.sales_tax)} />}
      </dl>
      {o.rebates.length > 0 && (
        <div className="mt-3 rounded-lg bg-ok-soft px-3 py-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-ok">Rebates applied</p>
          <ul className="mt-1 space-y-0.5 text-sm text-fg">
            {o.rebates.map((rb, i) => <li key={i} className="flex justify-between gap-2"><span>{rb.name}</span><span className="num">{money(rb.amount)}</span></li>)}
          </ul>
        </div>
      )}
      {showProfit && (
        <div className="mt-3 rounded-lg border border-line bg-surface-2 px-3 py-2">
          <p className="flex flex-wrap items-center justify-between gap-x-2 text-xs font-semibold uppercase tracking-wider text-muted">
            Your profit <span className="font-medium normal-case tracking-normal">Never shown to the customer</span>
          </p>
          <dl>
            {p.markup !== null && p.markup !== undefined && <Row k="Markup over cost" v={money(p.markup)} />}
            {p.broker_fee > 0 && <Row k="Broker fee" v={money(p.broker_fee)} />}
            {p.reserve_estimate > 0 && <Row k="Rate markup, estimated" v={money(p.reserve_estimate)} />}
            <Row k="Total" v={<span className="text-ok">{money(yours)}</span>} strong />
          </dl>
        </div>
      )}
    </div>
  );
}

export default function CalculatorPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState<Form>(EMPTY);
  const [dealTypes, setDealTypes] = useState<DealType[]>(["lease", "finance", "cash"]);
  const [leaseTerms, setLeaseTerms] = useState<number[]>([24, 36, 39, 48]);
  const [financeTerms, setFinanceTerms] = useState<number[]>([36, 48, 60, 72]);
  const [miles, setMiles] = useState(10000);
  const [taxLocationId, setTaxLocationId] = useState<string>("");
  const [zip, setZip] = useState("");
  const [downMode, setDownMode] = useState<"cash" | "target">("cash");
  const [isUsed, setIsUsed] = useState(false);
  const [capFees, setCapFees] = useState(false);
  const [capAcq, setCapAcq] = useState(true);
  const [extraRebates, setExtraRebates] = useState<number[]>([]);
  const [tab, setTab] = useState<DealType>("lease");
  // The deal type the user last picked; shown again as soon as it has payments
  const [preferredTab, setPreferredTab] = useState<DealType>("lease");
  const [selected, setSelected] = useState<DeskOption | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const [copied, setCopied] = useState(false);
  const [vinState, setVinState] = useState<{ busy: boolean; msg: string; tone: "ok" | "bad" | "" }>({ busy: false, msg: "", tone: "" });
  const skipLookup = useRef(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const org = useQuery({ queryKey: ["org"], queryFn: () => api<{ name: string; settings: Record<string, any> }>("/account/org") });
  const makes = useQuery({ queryKey: ["makes"], queryFn: () => api<Record<string, Record<string, string[]>>>("/catalog/makes") });
  const taxes = useQuery({ queryKey: ["tax-locations", "all"], queryFn: () => api<Page<TaxLocation>>("/tax-locations?limit=200") });

  const applyDefaults = () => {
    const s = org.data?.settings;
    if (!s) return;
    if (s.default_terms) setLeaseTerms(s.default_terms);
    if (s.finance_terms) setFinanceTerms(s.finance_terms);
    if (s.default_mileage) setMiles(s.default_mileage);
    if (s.default_broker_fee) setF((x) => ({ ...x, broker_fee: x.broker_fee || String(s.default_broker_fee) }));
  };
  useEffect(applyDefaults, [org.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const def = taxes.data?.items.find((t) => t.is_default);
    if (def && !taxLocationId) setTaxLocationId(String(def.id));
  }, [taxes.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadListing = (l: { vin: string; model_year: number; make: string; model: string; trim: string; msrp: number | null; price: number | null; condition?: string }) => {
    skipLookup.current = true;
    setF((x) => {
      const cost = l.price ?? l.msrp;
      const profit = num(x.profit) ?? 0;
      return {
        ...x, model_year: String(l.model_year), make: l.make, model: l.model, trim: l.trim, vin: l.vin,
        msrp: str(l.msrp), cost: str(cost), profit: str(profit), selling_price: cost ? str(cost + profit) : x.selling_price,
      };
    });
    setIsUsed(l.condition === "used" || l.condition === "certified");
    // The pricing lookup is skipped once so it does not overwrite the listing price
    setTimeout(() => { skipLookup.current = false; }, 500);
  };

  // Prefill from an inventory listing (?listing=ID)
  useEffect(() => {
    const id = params.get("listing");
    if (!id) return;
    api<ListingHit>(`/inventory/listings/${id}`).then(loadListing).catch(() => undefined);
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fill MSRP, invoice, cost and profit from the shared pricing index when the vehicle changes
  useEffect(() => {
    if (!f.make || !f.model) return;
    if (skipLookup.current) { skipLookup.current = false; return; }
    const qs = new URLSearchParams({ make: f.make, model: f.model, ...(f.model_year ? { model_year: f.model_year } : {}), ...(f.trim ? { trim: f.trim } : {}) });
    let cancelled = false;
    api<any>(`/pricing/lookup?${qs}`).then((p) => {
      if (cancelled || !p) return;
      setF((x) => {
        const cost = p.target_price ?? p.msrp;
        const profit = p.broker_fee ?? (num(x.profit) ?? 0);
        return { ...x, msrp: str(p.msrp), invoice: str(p.invoice), cost: str(cost), profit: str(profit), selling_price: str(cost + profit) };
      });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [f.make, f.model, f.trim, f.model_year]);

  // Cost, profit and selling price stay in step: editing any one updates the others
  const setPrice = (k: "cost" | "profit" | "selling_price") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setF((x) => {
      const next = { ...x, [k]: v };
      const cost = num(next.cost), profit = num(next.profit), sell = num(next.selling_price);
      if ((k === "cost" || k === "profit") && cost !== undefined) next.selling_price = str(cost + (profit ?? 0));
      if (k === "selling_price" && cost !== undefined && sell !== undefined) next.profit = str(sell - cost);
      return next;
    });
  };

  async function decodeVin() {
    const vin = f.vin.trim();
    if (!vin) return;
    setVinState({ busy: true, msg: "", tone: "" });
    try {
      const v = await api<any>(`/catalog/vin/${encodeURIComponent(vin)}`);
      if (v.source === "inventory") {
        loadListing(v);
        setVinState({ busy: false, msg: "Found in your inventory. Price filled in.", tone: "ok" });
      } else {
        setF((x) => ({ ...x, vin: v.vin, model_year: v.model_year ? String(v.model_year) : x.model_year, make: v.make, model: v.model, trim: v.trim || x.trim }));
        setVinState({ busy: false, msg: `Decoded: ${[v.model_year, v.make, v.model, v.trim].filter(Boolean).join(" ")}`, tone: "ok" });
      }
    } catch (e) {
      setVinState({ busy: false, msg: e instanceof Error ? e.message : "VIN lookup failed", tone: "bad" });
    }
  }

  function reset() {
    setF(EMPTY);
    setDealTypes(["lease", "finance", "cash"]);
    setIsUsed(false);
    setDownMode("cash");
    setExtraRebates([]);
    setSelected(null);
    setZip("");
    setVinState({ busy: false, msg: "", tone: "" });
    setTaxLocationId(String(taxes.data?.items.find((t) => t.is_default)?.id ?? ""));
    applyDefaults();
    if (params.get("listing")) setParams({});
  }

  const selling = num(f.selling_price);
  const request = useMemo(() => {
    const msrp = num(f.msrp);
    if (!f.make || !msrp || !selling || !dealTypes.length) return null;
    return {
      model_year: num(f.model_year) ?? null, make: f.make, model: f.model, trim: f.trim, vin: f.vin, is_used: isUsed,
      msrp, selling_price: selling, invoice: num(f.invoice) ?? null, cost: num(f.cost) ?? null, broker_fee: num(f.broker_fee) ?? 0,
      deal_types: dealTypes, lease_terms: leaseTerms.length ? leaseTerms : null, finance_terms: financeTerms.length ? financeTerms : null, annual_miles: miles,
      tax_location_id: taxLocationId && taxLocationId !== "custom" ? Number(taxLocationId) : null,
      tax_rate: taxLocationId === "custom" ? num(f.tax_rate) ?? 0 : null,
      cash_down: downMode === "cash" ? num(f.cash_down) ?? 0 : 0,
      target_due_at_signing: downMode === "target" ? num(f.target_das) ?? 0 : null,
      trade_allowance: num(f.trade_allowance) ?? 0, trade_payoff: num(f.trade_payoff) ?? 0, addons: num(f.addons) ?? 0,
      doc_fee: num(f.doc_fee) ?? null, registration_fee: num(f.registration_fee) ?? null, other_fees: num(f.other_fees) ?? null,
      capitalize_fees: capFees, capitalize_acq_fee: capAcq, extra_rebate_ids: extraRebates, custom_rebate: num(f.custom_rebate) ?? 0,
      mf_markup: num(f.mf_markup) ?? 0, mf_override: num(f.mf_override) ?? null, residual_override: num(f.residual_override) ?? null,
      rate_markup: num(f.rate_markup) ?? 0, apr_override: num(f.apr_override) ?? null,
    };
  }, [f, selling, dealTypes, leaseTerms, financeTerms, miles, taxLocationId, downMode, isUsed, capFees, capAcq, extraRebates]);

  const debounced = useDebounced(request);
  const desk = useQuery({
    queryKey: ["desk", JSON.stringify(debounced)],
    queryFn: () => api<DeskResponse>("/desk/calculate", { body: debounced }),
    enabled: !!debounced,
    placeholderData: (prev) => prev,
  });

  const byType = useMemo(() => {
    const out: Record<DealType, DeskOption[]> = { lease: [], finance: [], cash: [] };
    for (const o of desk.data?.options ?? []) out[o.deal_type].push(o);
    return out;
  }, [desk.data]);

  useEffect(() => {
    // Keep the same lender and term selected after a recalculation, otherwise pick the lowest payment
    const list = byType[tab];
    if (!list.length) { setSelected(null); return; }
    const same = selected && list.find((o) => o.lender_name === selected.lender_name && o.term === selected.term);
    setSelected(same || [...list].sort((a, b) => a.monthly_payment - b.monthly_payment)[0]);
  }, [byType, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (byType[preferredTab].length) { setTab(preferredTab); return; }
    if (!byType[tab].length) {
      const firstWithData = (["lease", "finance", "cash"] as DealType[]).find((t) => byType[t].length);
      if (firstWithData) setTab(firstWithData);
    }
  }, [byType]); // eslint-disable-line react-hooks/exhaustive-deps

  const vehicle = vehicleName({ model_year: num(f.model_year), make: f.make, model: f.model, trim: f.trim });
  const saveQuote = useMutation({
    mutationFn: () => {
      const idx = desk.data!.options.indexOf(selected!);
      return api<{ id: number }>("/quotes", { body: { title: vehicle, person_id: person?.id ?? null, request: debounced, selected_index: idx >= 0 ? idx : null } });
    },
    onSuccess: (q) => navigate(`/quotes/${q.id}`),
  });

  const makeKey = Object.keys(makes.data ?? {}).find((m) => m.toLowerCase() === f.make.toLowerCase()) ?? "";
  const modelsFor = makes.data?.[makeKey] ?? {};
  const trimsFor = modelsFor[Object.keys(modelsFor).find((m) => m.toLowerCase() === f.model.toLowerCase()) ?? ""] ?? [];

  const locations = taxes.data?.items ?? [];
  const zipMatches = zip.length >= 3 ? locations.filter((t) => t.zipcode.startsWith(zip)) : [];
  const chosenTax = locations.find((t) => String(t.id) === taxLocationId);
  useEffect(() => {
    if (zip.length === 5 && zipMatches.length) setTaxLocationId(String(zipMatches[0].id));
  }, [zip]); // eslint-disable-line react-hooks/exhaustive-deps

  const msrpN = num(f.msrp), profitN = num(f.profit), costN = num(f.cost);
  const showProfit = org.data?.settings?.show_profit !== false;
  const activeTabs = (["lease", "finance", "cash"] as DealType[]).filter((t) => dealTypes.includes(t));

  return (
    <div>
      <PageHeader
        title="Calculate"
        subtitle="Pick a vehicle and a location, set your price, and every lender on your rate sheets is priced as you type."
        actions={<Button variant="secondary" onClick={reset}><RotateCcw size={16} aria-hidden="true" /> Reset</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="Select vehicle"
          icon={Car}
          actions={<Segmented size="sm" label="New or used" value={isUsed ? "used" : "new"} onChange={(v) => setIsUsed(v === "used")} options={[{ id: "new", label: "New" }, { id: "used", label: "Used" }]} />}
        >
          <div className="space-y-2.5">
            <select aria-label="Year" value={f.model_year} onChange={set("model_year")} className={cx(fieldBase, "cursor-pointer")}>
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <ComboInput label="Make" list="cx-makes" options={Object.keys(makes.data ?? {})} value={f.make} onChange={set("make")} />
            <ComboInput label="Model" list="cx-models" options={Object.keys(modelsFor)} value={f.model} onChange={set("model")} />
            <ComboInput label="Trim" list="cx-trims" options={trimsFor} value={f.trim} onChange={set("trim")} />
            <div className="flex items-center gap-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); decodeVin(); }}>
              <input aria-label="VIN" placeholder="Enter a VIN" value={f.vin} onChange={set("vin")} maxLength={17} autoComplete="off" spellCheck={false} className={cx(fieldBase, "font-mono uppercase placeholder:font-sans placeholder:normal-case")} />
              <Button type="submit" variant="secondary" disabled={vinState.busy || f.vin.trim().length < 17}><ScanLine size={16} aria-hidden="true" /> Decode</Button>
            </form>
            {vinState.msg && <p role="status" className={cx("text-xs", vinState.tone === "bad" ? "text-bad" : "text-ok")}>{vinState.msg}</p>}
            <ListingPicker onPick={loadListing} />
          </div>
        </Card>

        <Card title="Location" icon={MapPin} actions={<Link to="/tax-locations" className="text-xs font-semibold text-accent-fg hover:underline">Manage</Link>}>
          <div className="space-y-3">
            <input
              aria-label="Customer ZIP code"
              placeholder="Enter a 5 digit ZIP code"
              inputMode="numeric"
              maxLength={5}
              value={zip}
              onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))}
              className={cx(fieldBase, "num")}
            />
            {zip.length >= 3 && !zipMatches.length && (
              <p className="flex items-start gap-1.5 text-xs text-muted"><Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> No saved location for that ZIP. Pick one below or add it under Manage.</p>
            )}
            <div role="radiogroup" aria-label="Tax location" className="scroll-thin max-h-52 space-y-1.5 overflow-y-auto p-0.5">
              {(zipMatches.length ? zipMatches : locations).map((t) => {
                const on = String(t.id) === taxLocationId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setTaxLocationId(String(t.id))}
                    className={cx("flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left ring-1 transition-colors", on ? "bg-accent-soft ring-accent" : "bg-surface ring-line hover:bg-surface-2")}
                  >
                    <span className="min-w-0">
                      <span className={cx("block truncate text-sm font-semibold", on ? "text-accent-fg" : "text-fg")}>{t.name}</span>
                      <span className="block text-xs text-muted">{t.state} {t.zipcode}</span>
                    </span>
                    <span className="num flex shrink-0 items-center gap-1.5 text-sm font-semibold text-fg">{t.tax_rate}%{on && <Check size={16} className="text-accent-fg" aria-hidden="true" />}</span>
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={taxLocationId === "custom"}
                onClick={() => setTaxLocationId("custom")}
                className={cx("flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold ring-1", taxLocationId === "custom" ? "bg-accent-soft text-accent-fg ring-accent" : "bg-surface text-fg ring-line hover:bg-surface-2")}
              >
                Custom tax rate
              </button>
            </div>
            {taxLocationId === "custom" ? (
              <Input label="Tax rate %" type="number" step="0.001" inputMode="decimal" value={f.tax_rate} onChange={set("tax_rate")} />
            ) : chosenTax ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                <dt className="text-muted">Lease tax</dt><dd className="text-right font-medium text-fg">{METHOD_LABEL[chosenTax.lease_tax_method] ?? chosenTax.lease_tax_method}</dd>
                <dt className="text-muted">Doc fee</dt><dd className="num text-right font-medium text-fg">{money0(chosenTax.doc_fee)}</dd>
                <dt className="text-muted">Registration</dt><dd className="num text-right font-medium text-fg">{money0(chosenTax.registration_fee)}</dd>
              </dl>
            ) : null}
          </div>
        </Card>

        <Card title="Vehicle pricing" icon={Tag}>
          <div className="space-y-2.5">
            <PriceRow label="MSRP"><MoneyInput aria-label="MSRP" placeholder="0" value={f.msrp} onChange={set("msrp")} /></PriceRow>
            <PriceRow label="Invoice"><MoneyInput aria-label="Invoice" placeholder="Optional" value={f.invoice} onChange={set("invoice")} /></PriceRow>
            <PriceRow label="Cost" hint={<p className="text-xs text-muted">What the dealer charges you</p>}><MoneyInput aria-label="Cost" placeholder="0" value={f.cost} onChange={setPrice("cost")} /></PriceRow>
            <PriceRow label="Profit" hint={<p className="text-xs text-muted">Added on top of cost</p>}><MoneyInput aria-label="Profit" placeholder="0" tone="good" value={f.profit} onChange={setPrice("profit")} /></PriceRow>
            <div className="border-t border-line pt-2.5">
              <PriceRow label="Selling price"><MoneyInput aria-label="Selling price" placeholder="0" className="[&_input]:font-bold" value={f.selling_price} onChange={setPrice("selling_price")} /></PriceRow>
            </div>
            {!!msrpN && !!selling && selling > msrpN && <p className="flex items-center gap-1.5 text-xs text-warn"><AlertTriangle size={14} aria-hidden="true" /> Selling price is {money0(selling - msrpN)} over MSRP.</p>}
            {costN !== undefined && profitN !== undefined && profitN < 0 && <p className="flex items-center gap-1.5 text-xs text-bad"><AlertTriangle size={14} aria-hidden="true" /> Selling below your cost.</p>}
            <div role="group" aria-label="Quote types" className="grid grid-cols-3 gap-2 pt-1">
              {(["lease", "finance", "cash"] as DealType[]).map((t) => (
                <Chip key={t} on={dealTypes.includes(t)} onClick={() => setDealTypes((d) => (d.includes(t) ? d.filter((x) => x !== t) : [...d, t]))}>
                  {DEAL_LABEL[t]}
                </Chip>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <Card title="Deal structure" icon={SlidersHorizontal}>
            <div className="grid gap-5 md:grid-cols-2">
              {dealTypes.includes("lease") && (
                <div className="space-y-3">
                  <TermChips label="Lease terms, months" all={LEASE_TERMS} value={leaseTerms} onChange={setLeaseTerms} />
                  <Field2 label="Miles per year">
                    <Segmented label="Miles per year" value={String(miles)} onChange={(v) => setMiles(Number(v))} options={MILEAGES.map((m) => ({ id: String(m), label: <span className="num">{(m / 1000).toLocaleString()}k</span> }))} />
                  </Field2>
                </div>
              )}
              {dealTypes.includes("finance") && <TermChips label="Finance terms, months" all={FINANCE_TERMS} value={financeTerms} onChange={setFinanceTerms} />}
              <Field2 label="Money down">
                <Segmented className="mb-2" label="Money down" value={downMode} onChange={setDownMode} options={[{ id: "cash", label: "Cash down" }, { id: "target", label: "Target drive off" }]} />
                {downMode === "cash" ? (
                  <MoneyInput aria-label="Cash down" value={f.cash_down} onChange={set("cash_down")} />
                ) : (
                  <MoneyInput aria-label="Target due at signing" placeholder="0 for sign and drive" value={f.target_das} onChange={set("target_das")} />
                )}
              </Field2>
              <div className="grid grid-cols-2 gap-3">
                <Field2 label="Trade value"><MoneyInput aria-label="Trade value" value={f.trade_allowance} onChange={set("trade_allowance")} /></Field2>
                <Field2 label="Trade payoff"><MoneyInput aria-label="Trade payoff" value={f.trade_payoff} onChange={set("trade_payoff")} /></Field2>
              </div>
            </div>
            <details className="group mt-4 rounded-lg border border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2">
                Fees, rebates and overrides
                <ChevronDown size={16} className="text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
                <Input label="Doc fee" type="number" placeholder={desk.data ? String(desk.data.fees.doc_fee) : ""} value={f.doc_fee} onChange={set("doc_fee")} />
                <Input label="Registration" type="number" placeholder={desk.data ? String(desk.data.fees.registration_fee) : ""} value={f.registration_fee} onChange={set("registration_fee")} />
                <Input label="Other fees" type="number" value={f.other_fees} onChange={set("other_fees")} />
                <Input label="Add ons" type="number" value={f.addons} onChange={set("addons")} />
                <Input label="Broker fee, paid separately" type="number" value={f.broker_fee} onChange={set("broker_fee")} />
                <Input label="Custom rebate" type="number" value={f.custom_rebate} onChange={set("custom_rebate")} />
                <Input label="Money factor markup" type="number" step="0.00001" placeholder="0.0004" value={f.mf_markup} onChange={set("mf_markup")} />
                <Input label="Money factor override" type="number" step="0.00001" value={f.mf_override} onChange={set("mf_override")} />
                <Input label="Residual override %" type="number" value={f.residual_override} onChange={set("residual_override")} />
                <Input label="Rate markup %" type="number" step="0.01" value={f.rate_markup} onChange={set("rate_markup")} />
                <Input label="APR override %" type="number" step="0.01" hint="Quotes outside financing when no program matches" value={f.apr_override} onChange={set("apr_override")} />
                <div className="flex flex-col justify-center gap-1.5">
                  <Checkbox label="Roll fees into the lease" checked={capFees} onChange={setCapFees} />
                  <Checkbox label="Roll acquisition fee into the lease" checked={capAcq} onChange={setCapAcq} />
                </div>
                {!!desk.data?.optional_rebates.length && (
                  <fieldset className="sm:col-span-2 lg:col-span-3">
                    <legend className="mb-1.5 text-xs font-semibold text-fg-2">Rebates that need proof</legend>
                    <div className="flex flex-col gap-1.5">
                      {desk.data.optional_rebates.map((r) => (
                        <Checkbox
                          key={r.id}
                          label={`${r.name}, ${money0(r.amount)}${r.requires_proof ? ` (${r.requires_proof})` : ""}`}
                          checked={extraRebates.includes(r.id)}
                          onChange={(c) => setExtraRebates((x) => (c ? [...x, r.id] : x.filter((i) => i !== r.id)))}
                        />
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>
            </details>
          </Card>

          <Card
            title={<span className="flex flex-wrap items-center gap-2">Payments {desk.data && <Badge tone="slate" className="normal-case tracking-normal">{desk.data.tax.name}, {desk.data.tax.rate}% tax</Badge>}</span>}
            icon={Wallet}
            actions={desk.isFetching ? <span className="text-xs font-medium text-muted" role="status">Updating</span> : null}
          >
            {!request ? (
              <Empty title="Add a vehicle and a price to see payments" icon={Car}>Choose a make and model from your pricing index, decode a VIN, or search your inventory. MSRP and price fill in automatically.</Empty>
            ) : desk.isLoading && !desk.data ? (
              <Spinner label="Calculating" />
            ) : (
              <div className="space-y-3">
                <ErrorText error={desk.error} />
                {desk.data?.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{w}</p>
                ))}
                {activeTabs.length > 1 && (
                  <Segmented label="Deal type" value={tab} onChange={(t) => { setTab(t); setPreferredTab(t); }} options={activeTabs.map((t) => ({ id: t, label: <>{DEAL_LABEL[t]} <span className="num text-xs font-medium">{byType[t].length}</span></> }))} />
                )}
                {byType[tab].length ? (
                  tab === "cash" ? <p className="text-sm text-fg-2">The cash price is in the summary.</p> : <PaymentGrid options={byType[tab]} selected={selected} onSelect={setSelected} />
                ) : (
                  <Empty title={`No ${tab} options`}>Add programs on the <Link to="/rates" className="font-semibold text-accent-fg hover:underline">Rate sheets</Link> page, or adjust the terms and mileage.</Empty>
                )}
              </div>
            )}
          </Card>
        </div>

        <aside aria-label="Selected payment" className="min-w-0 xl:sticky xl:top-6 xl:self-start">
          <Card
            title="Summary"
            icon={FileText}
            actions={selected ? (
              <>
                <Button variant="secondary" size="sm" onClick={async () => { await navigator.clipboard.writeText(optionText(vehicle, selected)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                  <ClipboardCopy size={14} aria-hidden="true" /> {copied ? "Copied" : "Copy text"}
                </Button>
                <Button size="sm" disabled={desk.isFetching} onClick={() => { saveQuote.reset(); setSaveOpen(true); }}>
                  <Save size={14} aria-hidden="true" /> Save quote
                </Button>
              </>
            ) : null}
          >
            {vehicle && <p className="mb-3 text-sm font-semibold text-fg">{vehicle}</p>}
            {selected ? <OptionDetail o={selected} showProfit={showProfit} /> : <p className="text-sm text-muted">Pick a payment to see the full breakdown, then save it as a quote or copy it into a text.</p>}
          </Card>
        </aside>
      </div>

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Save quote">
        <div className="space-y-3">
          <p className="text-sm text-fg-2">{vehicle}, {selected?.lender_name} {selected?.term ? `${selected.term} months` : ""} at {money(selected?.monthly_payment)}</p>
          <PersonPicker value={person} onChange={setPerson} label="Customer (optional)" />
          <ErrorText error={saveQuote.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaveOpen(false)}>Cancel</Button>
            <Button onClick={() => saveQuote.mutate()} disabled={saveQuote.isPending}>{saveQuote.isPending ? "Saving" : "Save and open"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
