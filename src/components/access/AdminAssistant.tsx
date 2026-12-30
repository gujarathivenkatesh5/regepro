import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/db";
import { askAdminAssistant } from "@/lib/admin-assistant.functions";

const EXAMPLES = [
  "Where do I create multi-day multi-session quotations & assign staff?",
  "Why can't my employee access Quotations or Multi-Day Projects?",
  "Why can't I add an API key?",
  "Where do I manage order/quote auto-selected review links?",
  "Which features are included in my subscription?",
];

/** Read-only help assistant: explains access and points to the right screen; it never changes settings. */
export function AdminAssistant({ open, onOpenChange, businessId, initial }: { open: boolean; onOpenChange: (o: boolean) => void; businessId: string | null; initial?: string }) {
  const ask = useServerFn(askAdminAssistant);
  const navigate = useNavigate();
  const [q, setQ] = useState(initial ?? "");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ answer: string; links: { id: string; title: string; href: string; kind: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (question: string) => {
    if (question.trim().length < 3) return;
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await ask({ data: { question: question.trim(), businessId } })); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  // Opened from search with a question: reset and answer when reopened with a new initial question.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      asked.current = null;
      return;
    }
    if (initial && asked.current !== initial) {
      asked.current = initial;
      setQ(initial);
      void run(initial);
    } else if (!initial && asked.current !== "") {
      asked.current = "";
      setQ("");
      setRes(null);
      setErr(null);
    }
  }, [open, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Admin assistant</DialogTitle>
          <DialogDescription>Ask about permissions, plans, limits or where a setting lives. It explains and links you there; it never changes anything by itself.</DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(q); }}>
          <Input aria-label="Your question" maxLength={400} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Why can't I add an API key?" />
          <Button type="submit" variant="hero" disabled={busy || q.trim().length < 3}>{busy ? <Loader2 className="animate-spin" /> : <Send />}<span className="sr-only">Ask</span></Button>
        </form>
        {!res && !busy && !err && <div className="flex flex-wrap gap-2">{EXAMPLES.map((x) => <Button key={x} size="sm" variant="glass" onClick={() => { setQ(x); void run(x); }}>{x}</Button>)}</div>}
        {busy && <p className="text-sm text-muted-foreground">Checking your account…</p>}
        {err && <p className="text-sm text-destructive">{err}</p>}
        {res && (
          <div className="space-y-3">
            <p className="whitespace-pre-line text-sm leading-relaxed">{res.answer}</p>
            {res.links.length > 0 && <div className="flex flex-wrap gap-2">{res.links.map((l) => <Button key={l.id} size="sm" variant="glass" onClick={() => { onOpenChange(false); void navigate({ href: l.href }); }}>{l.title}</Button>)}</div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
