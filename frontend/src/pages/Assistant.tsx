import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, ErrorText, PageHeader, Spinner, Textarea } from "../components/ui";
import { api } from "../lib/api";

type Msg = { role: "user" | "assistant"; content: string; tools?: string[] };
const SUGGESTIONS = ["Show my open opportunities", "Quote a 2026 Toyota RAV4 XLE lease at 10k miles", "Find Ana Lopez in the CRM", "How many deals are in each stage?"];

export default function Assistant() {
  const status = useQuery({ queryKey: ["ai-status"], queryFn: () => api<{ configured: boolean; model: string; tools: string[] }>("/ai/status") });
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const send = useMutation({
    mutationFn: (history: Msg[]) => api<{ reply: string; tool_calls: { tool: string }[] }>("/ai/chat", { body: { messages: history.map(({ role, content }) => ({ role, content })) } }),
    onSuccess: (r) => setMessages((m) => [...m, { role: "assistant", content: r.reply, tools: r.tool_calls.map((t) => t.tool) }]),
  });
  useEffect(() => endRef.current?.scrollIntoView({ block: "end" }), [messages, send.isPending]);

  function submit(text: string) {
    if (!text.trim() || send.isPending) return;
    const next = [...messages, { role: "user" as const, content: text.trim() }];
    setMessages(next);
    setInput("");
    send.mutate(next);
  }

  return (
    <div>
      <PageHeader title="AI assistant" subtitle="Ask about your CRM, quotes, inventory and rate sheet in plain English." />
      {status.data && !status.data.configured && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The assistant is off. Add an ANTHROPIC_API_KEY on the server to turn it on. You can also connect Claude directly from <Link to="/settings" className="font-medium underline">Settings</Link>.
        </p>
      )}
      <Card className="flex min-h-[60vh] flex-col">
        <div className="flex-1 space-y-3" aria-live="polite">
          {!messages.length && (
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => submit(s)} disabled={!status.data?.configured} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-200 disabled:opacity-50">{s}</button>
              ))}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
              <div className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm ${m.role === "user" ? "bg-accent text-white" : "bg-slate-100 text-slate-900"}`}>
                <p className="whitespace-pre-wrap">{m.content}</p>
                {!!m.tools?.length && <div className="mt-1.5 flex flex-wrap gap-1">{m.tools.map((t, j) => <Badge key={j}>{t}</Badge>)}</div>}
              </div>
            </div>
          ))}
          {send.isPending && <Spinner label="Thinking" />}
          <ErrorText error={send.error} />
          <div ref={endRef} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(input); }} className="mt-4 flex items-end gap-2 border-t border-slate-100 pt-4">
          <Textarea
            aria-label="Message"
            rows={2}
            className="flex-1"
            placeholder="Ask anything about your deals"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(input); } }}
          />
          <Button type="submit" disabled={!input.trim() || send.isPending || !status.data?.configured} aria-label="Send"><Send size={16} aria-hidden="true" /></Button>
        </form>
      </Card>
    </div>
  );
}
