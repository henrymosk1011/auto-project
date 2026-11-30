import { useState } from "react";
import { Button, ErrorText, Input } from "../components/ui";
import { useAuth } from "../lib/auth";

export default function Login() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ email: "", password: "", full_name: "", org_name: "" });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await login(form.email, form.password);
      else await register(form);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-ink p-10 text-white lg:flex">
        <div className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-lg font-semibold">BrokerDesk</span>
        </div>
        <div>
          <h1 className="text-3xl font-semibold leading-tight">Quote every lender in seconds.<br />Close more deals.</h1>
          <p className="mt-3 max-w-md text-slate-300">Lease and finance desking, your own rate sheets, shared pricing, and a CRM built for brokers and salespeople.</p>
        </div>
        <p className="text-xs text-slate-400">Payments are estimates until approved by the lender.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">{mode === "login" ? "Sign in" : "Create your workspace"}</h2>
            <p className="text-sm text-slate-600">{mode === "login" ? "Welcome back." : "You will be the owner of a new organization."}</p>
          </div>
          {mode === "register" && (
            <>
              <Input label="Company name" required value={form.org_name} onChange={set("org_name")} />
              <Input label="Your name" required value={form.full_name} onChange={set("full_name")} />
            </>
          )}
          <Input label="Email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
          <Input
            label="Password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={mode === "register" ? 10 : undefined}
            hint={mode === "register" ? "At least 10 characters" : undefined}
            required
            value={form.password}
            onChange={set("password")}
          />
          <ErrorText error={error} />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Please wait" : mode === "login" ? "Sign in" : "Create workspace"}
          </Button>
          <p className="text-center text-sm text-slate-700">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button type="button" className="font-medium text-accent-strong hover:underline" onClick={() => setMode(mode === "login" ? "register" : "login")}>
              {mode === "login" ? "Create a workspace" : "Sign in"}
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}
