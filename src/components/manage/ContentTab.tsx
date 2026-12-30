import { useState } from "react";
import { languageLabel } from "@/lib/language-script";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bookmark, Copy, Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { generateContent } from "@/lib/growth.functions";
import { CONTENT_TOOLS, type ContentTool } from "@/lib/growth-prompts";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { copyText } from "@/components/review/copy-text";
import { SectionCard, SimpleSelect } from "./shared";
import { cn } from "@/lib/utils";

const TONES = ["friendly", "professional", "premium", "festive", "simple", "energetic", "trustworthy"];
const TOOL_IDS = CONTENT_TOOLS.map((t) => t.id as string);

export function ContentTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const gen = useServerFn(generateContent);
  const [tool, setTool] = useState<ContentTool>("social_caption");
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("");
  const [offer, setOffer] = useState("");
  const [language, setLanguage] = useState("English");
  const [tone, setTone] = useState("friendly");
  const [length, setLength] = useState<"short" | "medium" | "long">("medium");
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<string[]>([]);

  const saved = useQuery({
    queryKey: ["saved-content", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("content_generations").select("id, tool, language, output, created_at").eq("business_id", businessId).eq("saved", true).in("tool", TOOL_IDS).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  async function run() {
    setBusy(true);
    try {
      const r = await gen({ data: { businessId, tool, topic, audience, offer, language: language as "English", tone, length, count: 3 } });
      setOptions(r.options);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't write content");
    } finally {
      setBusy(false);
    }
  }

  async function save(text: string) {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("content_generations").insert({ business_id: businessId, tool, language, tone, input: { topic, audience, offer, length }, output: text.slice(0, 20000), saved: true, created_by: u.user?.id ?? null });
    if (error) { toast.error(error.message); return; }
    toast.success("Saved");
    void qc.invalidateQueries({ queryKey: ["saved-content", businessId] });
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title="AI content studio" description="Captions, ads, WhatsApp messages, FAQs and SEO text from your business details. Always check before using — the AI only uses facts you give it.">
        <div className="mb-4 flex flex-wrap gap-2">
          {CONTENT_TOOLS.map((t) => (
            <button key={t.id} type="button" aria-pressed={tool === t.id} onClick={() => setTool(t.id)} className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", tool === t.id ? "border-primary bg-primary/15" : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground")}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="cs-topic">Product, service or topic</Label><Input id="cs-topic" maxLength={300} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Seasonal offer, new service launch, or event" /></div>
          <div className="grid gap-1.5"><Label htmlFor="cs-aud">Target customer (optional)</Label><Input id="cs-aud" maxLength={200} value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. local customers, families, or teams" /></div>
          <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="cs-offer">Offer details (optional — leave empty if there's no offer)</Label><Textarea id="cs-offer" rows={2} maxLength={300} value={offer} onChange={(e) => setOffer(e.target.value)} /></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:col-span-2">
            <SimpleSelect id="cs-lang" label="Language" value={language} onChange={setLanguage} options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))} />
            <SimpleSelect id="cs-tone" label="Tone" value={tone} onChange={setTone} options={TONES.map((t) => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1) }))} />
            <SimpleSelect id="cs-len" label="Length" value={length} onChange={(v) => setLength(v as typeof length)} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
          </div>
        </div>
        <Button variant="hero" className="mt-4" disabled={busy} onClick={run}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Write 3 options</Button>

        {options.length > 0 && (
          <div className="mt-4 grid gap-3">
            {options.map((o, i) => (
              <div key={i} className="rounded-xl border border-border p-3">
                <Textarea rows={Math.min(10, Math.max(3, o.split("\n").length + 1))} value={o} aria-label={`Option ${i + 1}`} onChange={(e) => setOptions((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} />
                <div className="mt-2 flex gap-2">
                  <Button variant="glass" size="sm" onClick={async () => (await copyText(o)) ? toast.success("Copied") : toast.error("Couldn't copy")}><Copy /> Copy</Button>
                  <Button variant="glass" size="sm" onClick={() => save(o)}><Bookmark /> Save</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Saved content">
        {saved.isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <span>Couldn&apos;t load saved content.</span>
            <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void saved.refetch()}>Retry</Button>
          </div>
        ) : (saved.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nothing saved yet.</p> : (
          <ul className="grid gap-2">
            {saved.data!.map((s) => (
              <li key={s.id} className="rounded-xl border border-border p-3 text-sm">
                <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                  {CONTENT_TOOLS.find((t) => t.id === s.tool)?.label} · {languageLabel(s.language)} · {new Date(s.created_at).toLocaleDateString()}
                  <span className="ml-auto flex gap-1">
                    <Button variant="ghost" size="icon" aria-label="Copy" onClick={async () => (await copyText(s.output)) && toast.success("Copied")}><Copy /></Button>
                    <Button variant="ghost" size="icon" aria-label="Delete" onClick={async () => { const { error } = await supabase.from("content_generations").delete().eq("id", s.id).eq("business_id", businessId); if (error) { toast.error(error.message); return; } void saved.refetch(); }}><Trash2 /></Button>
                  </span>
                </div>
                <p className="whitespace-pre-wrap">{s.output}</p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
