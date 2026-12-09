import { extendTailwindMerge } from "tailwind-merge";
import { X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";


// Our theme color names (fg, muted, line, ...) must be known so conflicting classes resolve to the last one
const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: ["ink", "ink-2", "snow", "accent", "accent-strong", "accent-soft", "accent-fg", "accent-deep", "canvas", "surface", "surface-2", "surface-3", "line", "line-strong", "fg", "fg-2", "muted", "faint", "bad", "bad-soft", "bad-strong", "warn", "warn-soft", "warn-strong", "ok", "ok-soft", "ok-strong", "info", "info-soft", "info-strong"],
      shadow: ["card", "pop"],
    },
  },
});
const cx = (...c: (string | false | null | undefined)[]) => merge(c.filter(Boolean).join(" "));

type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";
const variants: Record<Variant, string> = {
  primary: "bg-accent-strong text-snow shadow-card hover:bg-accent-deep",
  secondary: "bg-surface text-fg ring-1 ring-line-strong hover:bg-surface-2",
  soft: "bg-accent-soft text-accent-fg hover:bg-accent/20",
  ghost: "text-fg-2 hover:bg-surface-3",
  danger: "bg-surface text-bad ring-1 ring-bad/40 hover:bg-bad-soft",
};

export function Button({ variant = "primary", className, size = "md", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-10 px-3.5 text-sm",
        variants[variant],
        className,
      )}
    />
  );
}

export function IconButton({ label, icon: Icon, className, size = 18, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: LucideIcon; size?: number }) {
  return (
    <button type="button" aria-label={label} title={label} {...props} className={cx("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-3 hover:text-fg", className)}>
      <Icon size={size} aria-hidden="true" />
    </button>
  );
}

export const fieldBase =
  "h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-fg placeholder:text-muted transition-colors hover:border-faint focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 disabled:bg-surface-2 disabled:text-muted";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-fg-2">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Input({ label, hint, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  if (!label) return <input {...props} className={cx(fieldBase, className)} />;
  return <Field label={label} hint={hint} className={className}>{(id) => <input id={id} {...props} className={fieldBase} />}</Field>;
}

/** Dollar amount input with a $ prefix, right aligned like a ledger */
export function MoneyInput({ className, tone, ...props }: InputHTMLAttributes<HTMLInputElement> & { tone?: "good" }) {
  return (
    <div className={cx("relative", className)}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted" aria-hidden="true">$</span>
      <input type="number" inputMode="decimal" {...props} className={cx(fieldBase, "num pl-7 text-right font-medium", tone === "good" && "text-ok")} />
    </div>
  );
}

export function Select({ label, className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const cls = cx(fieldBase, "cursor-pointer pr-8");
  if (!label) return <select {...props} className={cx(cls, className)}>{children}</select>;
  return (
    <Field label={label} className={className}>
      {(id) => (
        <select id={id} {...props} className={cls}>
          {children}
        </select>
      )}
    </Field>
  );
}

export function Textarea({ label, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  const cls = cx(fieldBase, "h-auto py-2");
  if (!label) return <textarea {...props} className={cx(cls, className)} />;
  return <Field label={label} className={className}>{(id) => <textarea id={id} {...props} className={cls} />}</Field>;
}

export function Checkbox({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-fg">
      <input type="checkbox" className="h-4 w-4 rounded border-line-strong accent-accent-strong" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Two to four mutually exclusive choices, shown as a pill group */
export function Segmented<T extends string>({ options, value, onChange, label, size = "md", className }: {
  options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "md"; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx("inline-flex rounded-lg bg-surface-3 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx(
            "rounded-md font-semibold transition-colors",
            size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm",
            value === o.id ? "bg-surface text-fg shadow-card" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A toggle chip for multi select choices like deal types or terms */
export function Chip({ on, onClick, children, className, tone = "accent", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean; tone?: "accent" | "ok" | "info" }) {
  const onCls = { accent: "bg-accent-strong text-snow ring-accent-strong", ok: "bg-ok-strong text-snow ring-ok-strong", info: "bg-info-strong text-snow ring-info-strong" }[tone];
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      {...props}
      className={cx("inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 transition-colors", on ? onCls : "bg-surface text-fg-2 ring-line-strong hover:bg-surface-2", className)}
    >
      {children}
    </button>
  );
}

export function Card({ title, icon: Icon, actions, children, className, bodyClassName }: {
  title?: ReactNode; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <section className={cx("rounded-xl border border-line bg-surface shadow-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          {title && (
            <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-fg">
              {Icon && <Icon size={15} className="text-accent-fg" aria-hidden="true" />}
              {title}
            </h2>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        {eyebrow}
        <h1 className="text-2xl font-bold tracking-tight text-fg">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = "slate" | "green" | "amber" | "red" | "teal" | "blue";
const tones: Record<Tone, string> = {
  slate: "bg-surface-3 text-fg-2",
  green: "bg-ok-soft text-ok",
  amber: "bg-warn-soft text-warn",
  red: "bg-bad-soft text-bad",
  teal: "bg-accent-soft text-accent-fg",
  blue: "bg-info-soft text-info",
};

export function Badge({ children, tone = "slate", className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", tones[tone], className)}>{children}</span>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      className={cx("m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-fg shadow-pop backdrop:bg-ink/60", wide ? "max-w-3xl" : "max-w-lg")}
    >
      {open && (
        <div>
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="text-base font-semibold text-fg">{title}</h2>
            <IconButton label="Close" icon={X} onClick={onClose} />
          </div>
          <div className="scroll-thin max-h-[75vh] overflow-y-auto px-5 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Empty({ title, children, icon: Icon }: { title: string; children?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-surface-2 px-4 py-10 text-center">
      {Icon && <Icon size={28} className="mx-auto mb-2 text-faint" aria-hidden="true" />}
      <p className="text-sm font-semibold text-fg">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-muted" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Stat({ label, value, sub, icon: Icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
        {Icon && (
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent-fg" aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
      </div>
      <p className="num mt-1 text-2xl font-bold text-fg">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 rounded-lg bg-surface-3 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx("rounded-md px-3 py-1.5 text-sm font-semibold", value === t.id ? "bg-surface text-fg shadow-card" : "text-muted hover:text-fg")}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export { cx };
