import { useEffect, useState } from "react";
import { friendlyDbError } from "@/lib/db-errors";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Copy, Edit3, ExternalLink, EyeOff, Globe, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { slugify, SLUG_RE } from "@/lib/growth-rules";
import { templatesFor } from "@/lib/landing";
import { copyText } from "@/components/review/copy-text";
import { LandingEditor } from "./LandingEditor";
import { SectionCard } from "./shared";
import { cn } from "@/lib/utils";
import { invitationOrigin } from "@/lib/public-origin";

type Page = Tables<"landing_pages">;
type Named = { name: string; description?: string };

export function LandingTab({ business, services, initialTemplate }: { business: Tables<"businesses">; services: Named[]; initialTemplate?: string | undefined }) {
  const qc = useQueryClient();
  const key = ["landing-pages", business.id];
  const { data: pages = [], isLoading, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("landing_pages").select("*").eq("business_id", business.id).is("deleted_at", null).is("archived_at", null).neq("status", "archived").order("updated_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const [creating, setCreating] = useState(!!initialTemplate);
  const [editId, setEditId] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(invitationOrigin()), []);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const editing = pages.find((p) => p.id === editId);
  if (editing) return <LandingEditor key={editing.id} page={editing} business={business} onClose={() => { setEditId(null); void refresh(); }} onSaved={() => void refresh()} />;

  async function setStatus(p: Page, status: "draft" | "published" | "archived") {
    const { error } = await supabase.from("landing_pages").update({ status, ...(status === "published" ? { published_at: new Date().toISOString() } : {}), ...(status === "archived" ? { archived_at: new Date().toISOString() } : {}) }).eq("id", p.id).eq("business_id", business.id);
    if (error) { toast.error(friendlyDbError(error)); return; }
    toast.success(status === "published" ? "Published" : status === "archived" ? "Archived" : "Unpublished");
    void refresh();
  }

  async function duplicate(p: Page) {
    const { data: allRows, error: slugErr } = await supabase
      .from("landing_pages")
      .select("slug")
      .eq("business_id", business.id);
    if (slugErr) { toast.error(friendlyDbError(slugErr)); return; }
    const usedSlugs = new Set((allRows ?? []).map((x) => x.slug));
    const makeSlug = (suffix: string) => `${p.slug.slice(0, Math.max(1, 60 - suffix.length)).replace(/-+$/, "")}${suffix}`;
    let slug = makeSlug("-copy");
    let n = 2;
    while (usedSlugs.has(slug)) slug = makeSlug(`-copy-${n++}`);
    const { id: _id, created_at: _c, updated_at: _u, published_at: _p, ...rest } = p;
    const { error } = await supabase.from("landing_pages").insert({ ...rest, slug, title: `${p.title} (copy)`.slice(0, 120), status: "draft" });
    if (error) { toast.error(friendlyDbError(error)); return; }
    void refresh();
  }

  async function remove(p: Page) {
    if (!window.confirm(`Move "${p.title}" to the Archive & Recycle Center? Its enquiries stay in Leads.`)) return;
    const { error } = await supabase.from("landing_pages").update({ status: "archived", deleted_at: new Date().toISOString(), deletion_reason: "Removed from Landing Pages" }).eq("id", p.id).eq("business_id", business.id);
    if (error) { toast.error(friendlyDbError(error)); return; }
    void refresh();
  }

  const list = pages;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard
        title="Landing pages"
        description="Simple pages that bring enquiries: offers, catalogues, bookings, portfolios. Start from a template, edit every word, then publish."
        actions={
          <>
            <Button variant="hero" size="sm" onClick={() => setCreating(true)}><Plus /> New page</Button>
          </>
        }
      >
        {isLoading ? <div className="h-24 animate-pulse rounded-xl bg-muted" /> : isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            <p>Couldn't load your landing pages.</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : list.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No landing pages yet. Create one from a template.</p>
        ) : (
          <ul className="grid gap-2">
            {list.map((p) => {
              const url = `${origin}/p/${business.id}/${p.slug}`;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-secondary/30 p-3">
                  <div className="min-w-[180px] flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium">{p.title}</p>
                      <Badge variant={p.status === "published" ? "default" : "secondary"} className="capitalize">{p.status}</Badge>
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">/p/{business.id}/{p.slug}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button variant="glass" size="sm" onClick={() => setEditId(p.id)}><Edit3 /> Edit</Button>
                    {p.status === "published" ? (
                      <>
                        <Button asChild variant="ghost" size="icon" aria-label="Open page"><a href={url} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>
                        <Button variant="ghost" size="icon" aria-label="Copy link" onClick={async () => (await copyText(url)) && toast.success("Link copied")}><Copy /></Button>
                        <Button variant="ghost" size="sm" onClick={() => setStatus(p, "draft")}><EyeOff /> Unpublish</Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setStatus(p, "published")}><Globe /> Publish</Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => duplicate(p)}>Duplicate</Button>
                    {p.status !== "archived" && <Button variant="ghost" size="icon" aria-label="Archive" onClick={() => setStatus(p, "archived")}><Archive /></Button>}
                    <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => remove(p)}><Trash2 /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      <CreateDialog open={creating} onOpenChange={setCreating} business={business} services={services} existing={pages.map((p) => p.slug)} initialTemplate={initialTemplate} onCreated={(id) => { void refresh().then(() => setEditId(id)); }} />
    </div>
  );
}

function CreateDialog({ open, onOpenChange, business, services, existing, initialTemplate, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; business: Tables<"businesses">; services: Named[]; existing: string[]; initialTemplate?: string | undefined; onCreated: (id: string) => void }) {
  const templates = templatesFor(business.business_type);
  const [tpl, setTpl] = useState(initialTemplate && templates.some((t) => t.id === initialTemplate) ? initialTemplate : templates[0]!.id);
  const chosen = templates.find((t) => t.id === tpl) ?? templates[0]!;
  const [title, setTitle] = useState(chosen.label);
  const [slug, setSlug] = useState(slugify(chosen.label));
  const [slugTouched, setSlugTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const list = templatesFor(business.business_type);
    const nextTpl = initialTemplate && list.some((t) => t.id === initialTemplate) ? initialTemplate : list[0]!.id;
    const nextChosen = list.find((t) => t.id === nextTpl) ?? list[0]!;
    setTpl(nextTpl);
    setTitle(nextChosen.label);
    setSlug(slugify(nextChosen.label));
    setSlugTouched(false);
  }, [open, initialTemplate, business.id, business.business_type]);

  function pick(id: string) {
    const t = templates.find((x) => x.id === id)!;
    setTpl(id);
    setTitle(t.label);
    if (!slugTouched) setSlug(slugify(t.label));
  }

  async function create() {
    if (!SLUG_RE.test(slug)) { toast.error("The web address can use only small letters, numbers and dashes."); return; }
    if (existing.includes(slug)) { toast.error("You already have a page with this web address."); return; }
    setBusy(true);
    const sections = chosen.build({ name: business.name, location: business.location, description: business.description }, services.map((s) => ({ name: s.name, description: s.description ?? "" })));
    const { data, error } = await supabase.from("landing_pages").insert({
      business_id: business.id, slug, title: title.trim().slice(0, 120) || chosen.label, template: chosen.id, sections, primary_cta: chosen.primary, secondary_cta: chosen.secondary,
      seo_title: `${title} — ${business.name}`.slice(0, 70), seo_description: (business.description || `${title} by ${business.name}${business.location ? ` in ${business.location}` : ""}.`).slice(0, 170),
    }).select("id").single();
    setBusy(false);
    if (error) { toast.error(friendlyDbError(error)); return; }
    onOpenChange(false);
    onCreated(data.id);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New landing page</DialogTitle>
          <DialogDescription>Templates for your type of business are shown first.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
          {templates.map((t) => (
            <button key={t.id} type="button" aria-pressed={tpl === t.id} onClick={() => pick(t.id)} className={cn("rounded-xl border p-3 text-left text-sm transition-colors", tpl === t.id ? "border-primary bg-primary/10" : "border-border hover:border-primary/50")}>
              <span className="font-medium">{t.label}</span>
              {t.types.includes(business.business_type) && <Badge className="ml-2" variant="secondary">For you</Badge>}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="np-title">Page name</Label><Input id="np-title" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} /></div>
          <div className="grid gap-1.5"><Label htmlFor="np-slug">Web address</Label><Input id="np-slug" maxLength={60} value={slug} onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value)); }} /><p className="font-mono text-[11px] text-muted-foreground">/p/{business.id}/{slug || "…"}</p></div>
        </div>
        <Button variant="hero" disabled={busy || !slug} onClick={create}><Plus /> Create draft</Button>
      </DialogContent>
    </Dialog>
  );
}
