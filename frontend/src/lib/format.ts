const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export const money = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? "" : usd.format(n));
export const money0 = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? "" : usd0.format(n));
export const pct = (n: number | null | undefined) => (n === null || n === undefined ? "" : `${n}%`);
export const date = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? `${s}T12:00:00` : s).toLocaleDateString() : "");
export const dateTime = (s: string | null | undefined) => (s ? new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "");
export const fullName = (p: { first_name?: string; last_name?: string } | null | undefined) => (p ? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() : "");
export const vehicleName = (v: { model_year?: number | null; make?: string; model?: string; trim?: string }) =>
  [v.model_year, v.make, v.model, v.trim].filter(Boolean).join(" ");
export const phone = (s: string | null | undefined) => {
  const d = (s ?? "").replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : s ?? "";
};
export const shortDate = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? `${s}T12:00:00` : s).toLocaleDateString([], { month: "short", day: "numeric" }) : "");
