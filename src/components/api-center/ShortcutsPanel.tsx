import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ExternalShortcut } from "@/components/ids/RecordIdBadge";
import { isOfficialShortcutUrl } from "@/lib/dev-shortcuts";

type Shortcut = {
  id: string;
  key: string;
  category: string;
  label: string;
  description: string;
  url: string;
  position: number;
  active: boolean;
  provider_slug: string | null;
  setup_docs_url: string | null;
  help_text: string | null;
  format_hint: string | null;
};

export function ShortcutsPanel({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const { data = [], error, isLoading } = useQuery({
    queryKey: ["developer-shortcuts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("developer_shortcuts")
        .select("id, key, category, label, description, url, position, active, provider_slug, setup_docs_url, help_text, format_hint")
        .order("position");
      if (error) throw error;
      return data as Shortcut[];
    },
  });
  const [edit, setEdit] = useState<(Omit<Shortcut, "id"> & { id?: string }) | null>(null);
  const groups = [...new Set(data.map((s) => s.category))];

  const save = async () => {
    if (!edit) return;
    if (!/^https:\/\//.test(edit.url)) { toast.error("Links must start with https://"); return; }
    if (edit.setup_docs_url && !/^https:\/\//.test(edit.setup_docs_url)) { toast.error("Docs link must start with https://"); return; }
    const payload = {
      label: edit.label.trim(),
      url: edit.url.trim(),
      description: edit.description.trim(),
      active: edit.active,
      provider_slug: edit.provider_slug?.trim() || null,
      setup_docs_url: edit.setup_docs_url?.trim() || null,
      help_text: edit.help_text?.trim() || null,
      format_hint: edit.format_hint?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = edit.id
      ? await supabase.from("developer_shortcuts").update(payload).eq("id", edit.id)
      : await supabase.from("developer_shortcuts").insert({
          ...payload,
          key: edit.key.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 60),
          category: edit.category.trim().toLowerCase() || "other",
          position: data.length + 1,
        });
    if (error) { toast.error("Couldn't save the shortcut"); return; }
    toast.success(edit.id ? "Help link updated" : "Help link added");
    setEdit(null);
    void qc.invalidateQueries({ queryKey: ["developer-shortcuts"] });
    void qc.invalidateQueries({ queryKey: ["developer-shortcuts-active"] });
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading shortcuts…</p>;
  if (error) return <p className="text-sm text-destructive">Couldn't load developer shortcuts.</p>;
  return (
    <div className="space-y-4">
      {isAdmin && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">Changes here update the inline “Get API Key / Find Place ID” help links across the platform.</p>
          <Button size="sm" variant="hero" onClick={() => setEdit({ key: "", category: "ai", label: "", description: "", url: "https://", position: data.length + 1, active: true, provider_slug: "", setup_docs_url: "", help_text: "", format_hint: "" })}>
            Add Integration Help Link
          </Button>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <Card key={g}>
          <CardHeader className="pb-2"><CardTitle className="text-base capitalize">{g}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {data.filter((s) => s.category === g).map((s) => (
              <div key={s.id} className="flex items-start justify-between gap-2">
                <div className={s.active ? "" : "opacity-50"}>
                  <ExternalShortcut href={s.url} label={s.label} description={s.description} />
                  <p className="text-xs text-muted-foreground">{s.description}{!isOfficialShortcutUrl(s.url) && " · not an official provider domain"}</p>
                </div>
                {isAdmin && <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Edit</Button>}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{edit?.id ? "Edit Integration Help Link" : "Add Integration Help Link"}</DialogTitle></DialogHeader>
          {edit && (
            <div className="space-y-3">
              {!edit.id && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <div><Label htmlFor="sc-key">Key (lowercase-dashes)</Label><Input id="sc-key" value={edit.key} placeholder="e.g. ai-mistral" onChange={(e) => setEdit({ ...edit, key: e.target.value })} /></div>
                  <div><Label htmlFor="sc-cat">Category</Label><Input id="sc-cat" value={edit.category} placeholder="ai, google, meta, payments" onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></div>
                </div>
              )}
              <div><Label htmlFor="sc-label">Title</Label><Input id="sc-label" value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} /></div>
              <div><Label htmlFor="sc-url">Address (https)</Label><Input id="sc-url" value={edit.url} onChange={(e) => setEdit({ ...edit, url: e.target.value })} />
                {!isOfficialShortcutUrl(edit.url) && <p className="mt-1 text-xs text-destructive">This isn't a recognised official provider domain — double-check it.</p>}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Label htmlFor="sc-slug">Provider slug</Label><Input id="sc-slug" value={edit.provider_slug ?? ""} placeholder="openai, gemini, razorpay" onChange={(e) => setEdit({ ...edit, provider_slug: e.target.value })} /></div>
                <div><Label htmlFor="sc-fmt">Format hint</Label><Input id="sc-fmt" value={edit.format_hint ?? ""} placeholder="sk-... or ChIJ..." onChange={(e) => setEdit({ ...edit, format_hint: e.target.value })} /></div>
              </div>
              <div><Label htmlFor="sc-docs">Setup documentation URL (optional)</Label><Input id="sc-docs" value={edit.setup_docs_url ?? ""} placeholder="https://..." onChange={(e) => setEdit({ ...edit, setup_docs_url: e.target.value })} /></div>
              <div><Label htmlFor="sc-desc">Description</Label><Input id="sc-desc" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></div>
              <div><Label htmlFor="sc-help">Step-by-step help text</Label><Input id="sc-help" value={edit.help_text ?? ""} placeholder="Where to click in the provider console..." onChange={(e) => setEdit({ ...edit, help_text: e.target.value })} /></div>
              <div className="flex items-center gap-2"><Switch id="sc-active" checked={edit.active} onCheckedChange={(v) => setEdit({ ...edit, active: v })} /><Label htmlFor="sc-active">Shown to users</Label></div>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
