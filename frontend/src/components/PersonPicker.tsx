import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Page } from "../lib/api";
import { fullName } from "../lib/format";
import type { Person } from "../lib/types";
import { Input } from "./ui";

export function PersonPicker({ value, onChange, label = "Customer" }: { value: Person | null; onChange: (p: Person | null) => void; label?: string }) {
  const [q, setQ] = useState("");
  const results = useQuery({
    queryKey: ["people-pick", q],
    queryFn: () => api<Page<Person>>(`/crm/people?limit=8&q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2,
  });
  if (value)
    return (
      <div>
        <p className="mb-1 text-xs font-medium text-fg-2">{label}</p>
        <div className="flex items-center justify-between rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-sm">
          <span>{fullName(value)}{value.phone ? `, ${value.phone}` : ""}</span>
          <button type="button" className="text-xs font-medium text-accent-fg hover:underline" onClick={() => onChange(null)}>Change</button>
        </div>
      </div>
    );
  return (
    <div className="relative">
      <Input label={label} placeholder="Type a name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {q.length >= 2 && results.data && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
          {results.data.items.length ? (
            results.data.items.map((p) => (
              <li key={p.id}>
                <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { onChange(p); setQ(""); }}>
                  {fullName(p)} <span className="text-muted">{p.email || p.phone}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm text-muted">No matches</li>
          )}
        </ul>
      )}
    </div>
  );
}
