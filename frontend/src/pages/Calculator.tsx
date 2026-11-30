import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCopy, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PersonPicker } from "../components/PersonPicker";
import { Badge, Button, Card, Checkbox, Empty, ErrorText, Input, Modal, PageHeader, Select, Spinner, Tabs, cx } from "../components/ui";
import { api, type Page } from "../lib/api";
import { money, money0, vehicleName } from "../lib/format";
import type { DealType, DeskOption, DeskResponse, Person } from "../lib/types";

const LEASE_TERMS = [24, 27, 30, 33, 36, 39, 42, 48];
const FINANCE_TERMS = [36, 48, 60, 72, 84];
const MILEAGES = [7500, 10000, 12000, 15000];

type Form = Record<string, string>;
const EMPTY: Form = {
  model_year: String(new Date().getFullYear()), make: "", model: "", trim: "", vin: "",
  msrp: "", selling_price: "", invoice: "", broker_fee: "",
  cash_down: "0", target_das: "", trade_allowance: "", trade_payoff: "", addons: "",
  doc_fee: "", registration_fee: "", other_fees: "", tax_rate: "",
  mf_markup: "", mf_override: "", residual_override: "", rate_markup: "", apr_override: "", custom_rebate: "",
};

const num = (s: string | undefined) => (s === undefined || s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s));

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function TermChips({ all, value, onChange, label }: { all: number[]; value: number[]; onChange: (v: number[]) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-slate-700">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {all.map((t) => {
          const on = value.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== t) : [...value, t].sort((a, b) => a - b))}
              className={cx("num rounded-md px-2.5 py-1 text-xs font-medium ring-1", on ? "bg-accent text-white ring-accent" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50")}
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
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Monthly payment by lender and term. Lowest payment per term is marked best.</caption>
        <thead>
          <tr className="text-xs uppercase tracking-wide text-slate-600">
            <th scope="col" className="px-2 py-2 text-left font-medium">Lender</th>
            {terms.map((t) => <th key={t} scope="col" className="num px-2 py-2 text-right font-medium">{t} mo</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lenders.map((l) => (
            <tr key={l}>
              <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-medium text-slate-900">{l}</th>
              {terms.map((t) => {
                const o = options.find((x) => x.lender_name === l && x.term === t);
                if (!o) return <td key={t} className="px-2 py-2 text-right text-slate-500">n/a</td>;
                const isSel = selected === o;
                const isBest = o.monthly_payment === best[t];
                return (
                  <td key={t} className="px-1 py-1 text-right">
                    <button
                      type="button"
                      onClick={() => onSelect(o)}
                      aria-pressed={isSel}
                      aria-label={`${l} ${t} months ${money(o.monthly_payment)} per month${isBest ? ", best" : ""}`}
                      className={cx(
                        "num w-full rounded-md px-2 py-1.5 text-right ring-1 transition-colors",
                        isSel ? "bg-accent text-white ring-accent" : isBest ? "bg-accent-soft text-accent-strong ring-accent/30 hover:bg-accent/15" : "bg-white text-slate-900 ring-slate-200 hover:bg-slate-50",
                      )}
                    >
                      <span className="block font-semibold">{money0(o.monthly_payment)}</span>
                      <span className={cx("block text-xs", isSel ? "text-white/90" : "text-slate-600")}>{money0(o.due_at_signing)} due</span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <dt className="text-slate-600">{k}</dt>
      <dd className={cx("num text-right", strong ? "font-semibold text-slate-900" : "text-slate-800")}>{v}</dd>
    </div>
  );
}

function OptionDetail({ o }: { o: DeskOption }) {
  const r = o.result;
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <p className="num text-3xl font-semibold text-slate-900">{o.deal_type === "cash" ? money(r.out_the_door) : money(o.monthly_payment)}</p>
        <p className="text-sm text-slate-600">{o.deal_type === "cash" ? "out the door" : `per month, ${o.term} months`}</p>
      </div>
      <p className="mt-0.5 text-sm text-slate-700">{o.lender_name}{o.program_code ? ` (${o.program_code})` : ""}</p>
      {o.residual_estimated && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-900"><AlertTriangle size={14} aria-hidden="true" /> Residual estimated from another mileage tier. Confirm with the lender.</p>
      )}
      <dl className="mt-3 divide-y divide-slate-100">
        <Row k={o.deal_type === "finance" ? "Down payment" : "Due at signing"} v={money(o.due_at_signing)} strong />
        {o.deal_type === "lease" && (
          <>
            <Row k="Money factor" v={`${o.money_factor?.toFixed(5)} (${o.apr}% APR)`} />
            <Row k="Residual" v={`${o.residual_pct}% (${money(r.residual_value)})`} />
            <Row k="Gross cap cost" v={money(r.gross_cap_cost)} />
            <Row k="Cap reduction" v={money(r.cap_reduction)} />
            <Row k="Adjusted cap cost" v={money(r.adjusted_cap_cost)} />
            <Row k="Depreciation" v={money(r.depreciation)} />
            <Row k="Rent charge" v={money(r.rent_charge)} />
            <Row k="Monthly tax" v={money(r.monthly_tax)} />
            <Row k="Acquisition fee" v={money(o.acquisition_fee)} />
            {o.cash_down !== undefined && o.cash_down < 0 && <Row k="Rolled into lease" v={money(-o.cash_down)} />}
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
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">Rebates applied</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {o.rebates.map((rb, i) => <li key={i} className="flex justify-between"><span>{rb.name}</span><span className="num">{money(rb.amount)}</span></li>)}
          </ul>
        </div>
      )}
      <div className="mt-3 rounded-lg bg-slate-50 p-3">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-600">Your profit (not shown to customer)</p>
        <dl>
          {o.profit.front !== null && <Row k="Front gross" v={money(o.profit.front)} />}
          <Row k="Broker fee" v={money(o.profit.broker_fee)} />
          {o.profit.reserve_estimate > 0 && <Row k="Rate markup (estimate)" v={money(o.profit.reserve_estimate)} />}
        </dl>
      </div>
    </div>
  );
}

export default function CalculatorPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [f, setF] = useState<Form>(EMPTY);
  const [dealTypes, setDealTypes] = useState<DealType[]>(["lease", "finance", "cash"]);
  const [leaseTerms, setLeaseTerms] = useState<number[]>([24, 36, 39, 48]);
  const [financeTerms, setFinanceTerms] = useState<number[]>([36, 48, 60, 72]);
  const [miles, setMiles] = useState(10000);
  const [taxLocationId, setTaxLocationId] = useState<string>("");
  const [downMode, setDownMode] = useState<"cash" | "target">("cash");
  const [isUsed, setIsUsed] = useState(false);
  const [capFees, setCapFees] = useState(false);
  const [capAcq, setCapAcq] = useState(true);
  const [extraRebates, setExtraRebates] = useState<number[]>([]);
  const [tab, setTab] = useState<DealType>("lease");
  const [selected, setSelected] = useState<DeskOption | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const org = useQuery({ queryKey: ["org"], queryFn: () => api<{ settings: Record<string, any> }>("/account/org") });
  const makes = useQuery({ queryKey: ["makes"], queryFn: () => api<Record<string, Record<string, string[]>>>("/catalog/makes") });
  const taxes = useQuery({ queryKey: ["tax-locations", "all"], queryFn: () => api<Page<{ id: number; name: string; tax_rate: number; is_default: boolean }>>("/tax-locations?limit=200") });

  useEffect(() => {
    const s = org.data?.settings;
    if (!s) return;
    if (s.default_terms) setLeaseTerms(s.default_terms);
    if (s.finance_terms) setFinanceTerms(s.finance_terms);
    if (s.default_mileage) setMiles(s.default_mileage);
    if (s.default_broker_fee) setF((x) => ({ ...x, broker_fee: x.broker_fee || String(s.default_broker_fee) }));
  }, [org.data]);

  useEffect(() => {
    const def = taxes.data?.items.find((t) => t.is_default);
    if (def && !taxLocationId) setTaxLocationId(String(def.id));
  }, [taxes.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prefill from an inventory listing (?listing=ID)
  useEffect(() => {
    const id = params.get("listing");
    if (!id) return;
    api<any>(`/inventory/listings/${id}`).then((l) => {
      setF((x) => ({ ...x, model_year: String(l.model_year), make: l.make, model: l.model, trim: l.trim, vin: l.vin, msrp: l.msrp ? String(l.msrp) : x.msrp, selling_price: l.price ? String(l.price) : x.selling_price }));
      setIsUsed(l.condition === "used");
    });
  }, [params]);

  // Fill MSRP and price from the shared pricing index when the vehicle changes
  useEffect(() => {
    if (!f.make || !f.model) return;
    const qs = new URLSearchParams({ make: f.make, model: f.model, ...(f.model_year ? { model_year: f.model_year } : {}), ...(f.trim ? { trim: f.trim } : {}) });
    let cancelled = false;
    api<any>(`/pricing/lookup?${qs}`).then((p) => {
      if (cancelled || !p) return;
      setF((x) => ({
        ...x,
        msrp: String(p.msrp),
        selling_price: String(p.target_price ?? p.msrp),
        invoice: p.invoice ? String(p.invoice) : "",
        broker_fee: p.broker_fee !== null && p.broker_fee !== undefined ? String(p.broker_fee) : x.broker_fee,
      }));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [f.make, f.model, f.trim, f.model_year]);

  const request = useMemo(() => {
    const msrp = num(f.msrp), price = num(f.selling_price);
    if (!f.make || !msrp || !price || !dealTypes.length) return null;
    return {
      model_year: num(f.model_year) ?? null, make: f.make, model: f.model, trim: f.trim, vin: f.vin, is_used: isUsed,
      msrp, selling_price: price, invoice: num(f.invoice) ?? null, broker_fee: num(f.broker_fee) ?? 0,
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
  }, [f, dealTypes, leaseTerms, financeTerms, miles, taxLocationId, downMode, isUsed, capFees, capAcq, extraRebates]);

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

  const modelsFor = makes.data?.[Object.keys(makes.data ?? {}).find((m) => m.toLowerCase() === f.make.toLowerCase()) ?? ""] ?? {};
  const trimsFor = modelsFor[Object.keys(modelsFor).find((m) => m.toLowerCase() === f.model.toLowerCase()) ?? ""] ?? [];

  return (
    <div>
      <PageHeader title="Calculator" subtitle="Price every lender on your rate sheet. Results update as you type." />
      <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
        <div className="space-y-4">
          <Card title="Vehicle">
            <div className="grid grid-cols-2 gap-3">
              <Input label="Year" type="number" value={f.model_year} onChange={set("model_year")} />
              <Input label="Make" list="makes" required value={f.make} onChange={set("make")} />
              <Input label="Model" list="models" value={f.model} onChange={set("model")} />
              <Input label="Trim" list="trims" value={f.trim} onChange={set("trim")} />
              <Input label="VIN" className="col-span-2" value={f.vin} onChange={set("vin")} />
              <datalist id="makes">{Object.keys(makes.data ?? {}).map((m) => <option key={m} value={m} />)}</datalist>
              <datalist id="models">{Object.keys(modelsFor).map((m) => <option key={m} value={m} />)}</datalist>
              <datalist id="trims">{trimsFor.map((m) => <option key={m} value={m} />)}</datalist>
              <div className="col-span-2"><Checkbox label="Used vehicle" checked={isUsed} onChange={setIsUsed} /></div>
            </div>
          </Card>
          <Card title="Price">
            <div className="grid grid-cols-2 gap-3">
              <Input label="MSRP" type="number" inputMode="decimal" value={f.msrp} onChange={set("msrp")} />
              <Input label="Selling price" type="number" inputMode="decimal" value={f.selling_price} onChange={set("selling_price")} />
              <Input label="Invoice" type="number" inputMode="decimal" value={f.invoice} onChange={set("invoice")} />
              <Input label="Broker fee" type="number" inputMode="decimal" value={f.broker_fee} onChange={set("broker_fee")} />
            </div>
          </Card>
          <Card title="Deal">
            <div className="space-y-3">
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-slate-700">Quote types</legend>
                <div className="flex gap-4">
                  {(["lease", "finance", "cash"] as DealType[]).map((t) => (
                    <Checkbox key={t} label={t[0].toUpperCase() + t.slice(1)} checked={dealTypes.includes(t)} onChange={(c) => setDealTypes((d) => (c ? [...d, t] : d.filter((x) => x !== t)))} />
                  ))}
                </div>
              </fieldset>
              {dealTypes.includes("lease") && <TermChips label="Lease terms" all={LEASE_TERMS} value={leaseTerms} onChange={setLeaseTerms} />}
              {dealTypes.includes("lease") && (
                <Select label="Miles per year" value={miles} onChange={(e) => setMiles(Number(e.target.value))}>
                  {MILEAGES.map((m) => <option key={m} value={m}>{m.toLocaleString()}</option>)}
                </Select>
              )}
              {dealTypes.includes("finance") && <TermChips label="Finance terms" all={FINANCE_TERMS} value={financeTerms} onChange={setFinanceTerms} />}
              <Select label="Tax location" value={taxLocationId} onChange={(e) => setTaxLocationId(e.target.value)}>
                <option value="">Default</option>
                {taxes.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.tax_rate}%)</option>)}
                <option value="custom">Custom rate</option>
              </Select>
              {taxLocationId === "custom" && <Input label="Tax rate %" type="number" step="0.001" value={f.tax_rate} onChange={set("tax_rate")} />}
              <div>
                <p className="mb-1 text-xs font-medium text-slate-700">Money down</p>
                <div className="mb-2 flex gap-1 rounded-lg bg-slate-100 p-1">
                  {(["cash", "target"] as const).map((m) => (
                    <button key={m} type="button" aria-pressed={downMode === m} onClick={() => setDownMode(m)} className={cx("flex-1 rounded-md px-2 py-1 text-xs font-medium", downMode === m ? "bg-white shadow-sm" : "text-slate-700")}>
                      {m === "cash" ? "Cash down" : "Target due at signing"}
                    </button>
                  ))}
                </div>
                {downMode === "cash" ? (
                  <Input aria-label="Cash down" type="number" value={f.cash_down} onChange={set("cash_down")} />
                ) : (
                  <Input aria-label="Target due at signing" type="number" placeholder="0 for sign and drive" value={f.target_das} onChange={set("target_das")} />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Trade value" type="number" value={f.trade_allowance} onChange={set("trade_allowance")} />
                <Input label="Trade payoff" type="number" value={f.trade_payoff} onChange={set("trade_payoff")} />
              </div>
            </div>
          </Card>
          <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-900">Fees, rebates and overrides</summary>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-4">
              <Input label="Doc fee" type="number" placeholder={desk.data ? String(desk.data.fees.doc_fee) : ""} value={f.doc_fee} onChange={set("doc_fee")} />
              <Input label="Registration" type="number" placeholder={desk.data ? String(desk.data.fees.registration_fee) : ""} value={f.registration_fee} onChange={set("registration_fee")} />
              <Input label="Other fees" type="number" value={f.other_fees} onChange={set("other_fees")} />
              <Input label="Add ons" type="number" value={f.addons} onChange={set("addons")} />
              <div className="col-span-2 flex flex-col gap-1.5">
                <Checkbox label="Roll fees into the lease" checked={capFees} onChange={setCapFees} />
                <Checkbox label="Roll acquisition fee into the lease" checked={capAcq} onChange={setCapAcq} />
              </div>
              <Input label="Money factor markup" type="number" step="0.00001" placeholder="0.0004" value={f.mf_markup} onChange={set("mf_markup")} />
              <Input label="Money factor override" type="number" step="0.00001" value={f.mf_override} onChange={set("mf_override")} />
              <Input label="Residual override %" type="number" value={f.residual_override} onChange={set("residual_override")} />
              <Input label="Rate markup %" type="number" step="0.01" value={f.rate_markup} onChange={set("rate_markup")} />
              <Input label="APR override %" type="number" step="0.01" hint="Quotes outside financing when no program matches" value={f.apr_override} onChange={set("apr_override")} />
              <Input label="Custom rebate" type="number" value={f.custom_rebate} onChange={set("custom_rebate")} />
              {!!desk.data?.optional_rebates.length && (
                <fieldset className="col-span-2">
                  <legend className="mb-1 text-xs font-medium text-slate-700">Rebates that need proof</legend>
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
        </div>

        <div className="space-y-4">
          {!request ? (
            <Card><Empty title="Enter a make, MSRP and selling price">Pick a vehicle from your pricing index and the numbers fill in automatically.</Empty></Card>
          ) : desk.isLoading && !desk.data ? (
            <Card><Spinner label="Calculating" /></Card>
          ) : (
            <>
              <ErrorText error={desk.error} />
              {desk.data?.warnings.map((w) => (
                <p key={w} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{w}</p>
              ))}
              <Card
                title={<span>{vehicle || "Results"} {desk.data && <Badge tone="slate">{desk.data.tax.name}, {desk.data.tax.rate}% tax</Badge>}</span>}
                actions={desk.isFetching ? <span className="text-xs text-slate-600" role="status">Updating</span> : null}
              >
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={(["lease", "finance", "cash"] as DealType[]).filter((t) => dealTypes.includes(t)).map((t) => ({ id: t, label: `${t[0].toUpperCase() + t.slice(1)} (${byType[t].length})` }))}
                />
                {byType[tab].length ? (
                  tab === "cash" ? <OptionDetail o={byType.cash[0]} /> : <PaymentGrid options={byType[tab]} selected={selected} onSelect={setSelected} />
                ) : (
                  <Empty title={`No ${tab} options`}>Add programs on the Rate sheets page, or adjust terms and mileage.</Empty>
                )}
              </Card>
              {selected && (
                <Card
                  title="Selected option"
                  actions={
                    <>
                      <Button variant="secondary" size="sm" onClick={async () => { await navigator.clipboard.writeText(optionText(vehicle, selected)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                        <ClipboardCopy size={14} aria-hidden="true" /> {copied ? "Copied" : "Copy text"}
                      </Button>
                      <Button size="sm" disabled={desk.isFetching} onClick={() => { saveQuote.reset(); setSaveOpen(true); }}>
                        <Save size={14} aria-hidden="true" /> Save quote
                      </Button>
                    </>
                  }
                >
                  {tab !== "cash" && <OptionDetail o={selected} />}
                  {tab === "cash" && <p className="text-sm text-slate-700">Cash details are shown above.</p>}
                </Card>
              )}
            </>
          )}
        </div>
      </div>

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Save quote">
        <div className="space-y-3">
          <p className="text-sm text-slate-700">{vehicle}, {selected?.lender_name} {selected?.term ? `${selected.term} mo` : ""} at {money(selected?.monthly_payment)}</p>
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
