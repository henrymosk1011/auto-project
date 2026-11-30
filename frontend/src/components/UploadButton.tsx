import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { upload } from "../lib/api";
import { Button } from "./ui";

type Result = { created?: number; updated?: number; removed?: number; errors?: { line: number; error: string }[] };

export function UploadButton({ path, label, invalidate }: { path: string; label: string; invalidate: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await upload<Result>(path, file);
      if (r.errors?.length) {
        setMsg({ ok: false, text: `Nothing imported. Fix these rows: ${r.errors.slice(0, 5).map((e) => `line ${e.line} (${e.error})`).join("; ")}` });
      } else {
        const parts = [r.created !== undefined && `${r.created} added`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} removed`].filter(Boolean);
        setMsg({ ok: true, text: `Imported: ${parts.join(", ")}` });
        qc.invalidateQueries({ queryKey: [invalidate] });
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Upload failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input ref={ref} type="file" accept=".csv,text/csv" className="hidden" aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      <Button variant="secondary" onClick={() => ref.current?.click()} disabled={busy}>
        <Upload size={16} aria-hidden="true" /> {busy ? "Uploading" : label}
      </Button>
      {msg && (
        <p role="status" className={`w-full rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-accent-soft text-accent-strong" : "bg-red-50 text-red-800"}`}>
          {msg.text}
        </p>
      )}
    </>
  );
}
