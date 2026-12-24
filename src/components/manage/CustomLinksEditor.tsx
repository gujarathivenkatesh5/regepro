import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CustomLinkIcon } from "@/components/shared/CustomLinksList";
import {
  CUSTOM_LINK_ICONS,
  CUSTOM_LINK_TYPES,
  defaultIconForLinkType,
  normalizeCustomLinkUrl,
  type CustomLinkRow,
} from "@/lib/custom-links";

const sel = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function CustomLinksEditor({
  links,
  onChange,
}: {
  links: CustomLinkRow[];
  onChange: (next: CustomLinkRow[]) => void;
}) {
  function addLink() {
    onChange([
      ...links,
      {
        title: "",
        url: "",
        link_type: "website",
        custom_type: "",
        icon: "globe",
        display_order: links.length,
        is_public: true,
        is_active: true,
        open_in_new_tab: true,
      },
    ]);
  }

  function update(index: number, patch: Partial<CustomLinkRow>) {
    onChange(links.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function remove(index: number) {
    onChange(links.filter((_, i) => i !== index).map((item, i) => ({ ...item, display_order: i })));
  }

  function move(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= links.length) return;
    const next = [...links];
    const a = next[index]!;
    next[index] = next[target]!;
    next[target] = a;
    onChange(next.map((item, i) => ({ ...item, display_order: i })));
  }

  return (
    <div className="mt-6 space-y-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-base font-semibold">Custom Links</h4>
          <p className="text-xs text-muted-foreground">
            Add links to your websites, booking pages, online stores, portfolios, menus, payment pages, or apps.
          </p>
        </div>
        <Button type="button" variant="glass" size="sm" onClick={addLink}>
          <Plus /> Add Custom Link
        </Button>
      </div>

      {links.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          No custom links yet. Click "Add Custom Link" to show extra destinations on your public profile and landing page.
        </p>
      ) : (
        <div className="space-y-3">
          {links.map((link, i) => {
            const checked = link.url.trim() ? normalizeCustomLinkUrl(link.url) : null;
            return (
              <div key={link.id ?? i} className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="grid size-7 place-items-center rounded-md bg-primary/10 text-primary">
                      <CustomLinkIcon icon={link.icon} className="size-3.5" />
                    </span>
                    <span>Link #{i + 1}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Move link up" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Move link down" disabled={i === links.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown className="size-4" />
                    </Button>
                    {checked?.ok && (
                      <Button asChild type="button" size="icon" variant="ghost" className="size-8" aria-label="Test link">
                        <a href={checked.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" /></a>
                      </Button>
                    )}
                    <Button type="button" size="icon" variant="ghost" className="size-8 text-destructive" aria-label="Delete link" onClick={() => remove(i)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1">
                    <Label className="text-xs">Link Title *</Label>
                    <Input maxLength={80} placeholder="e.g. Our Website, Online Menu, Pay Online" value={link.title} onChange={(e) => update(i, { title: e.target.value })} />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">URL *</Label>
                    <Input maxLength={500} placeholder="https://example.com" value={link.url} onChange={(e) => update(i, { url: e.target.value })} />
                    {checked && !checked.ok && <p className="text-xs text-destructive">{checked.error}</p>}
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">Link Type</Label>
                    <select
                      className={sel}
                      value={link.link_type}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        update(i, { link_type: nextType, icon: defaultIconForLinkType(nextType) });
                      }}
                    >
                      {CUSTOM_LINK_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">Icon</Label>
                    <select className={sel} value={link.icon} onChange={(e) => update(i, { icon: e.target.value })}>
                      {CUSTOM_LINK_ICONS.map((ic) => <option key={ic.id} value={ic.id}>{ic.label}</option>)}
                    </select>
                  </div>
                  {link.link_type === "other" && (
                    <div className="grid gap-1 sm:col-span-2">
                      <Label className="text-xs">Custom Type Label</Label>
                      <Input maxLength={40} placeholder="e.g. Brochure, Price List" value={link.custom_type} onChange={(e) => update(i, { custom_type: e.target.value })} />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-4 pt-1 text-xs">
                  <label className="flex items-center gap-2"><Switch className="shrink-0" checked={link.is_active} onCheckedChange={(v) => update(i, { is_active: v })} /> Active</label>
                  <label className="flex items-center gap-2"><Switch className="shrink-0" checked={link.is_public} onCheckedChange={(v) => update(i, { is_public: v })} /> Public</label>
                  <label className="flex items-center gap-2"><Switch className="shrink-0" checked={link.open_in_new_tab} onCheckedChange={(v) => update(i, { open_in_new_tab: v })} /> Open in new tab</label>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}