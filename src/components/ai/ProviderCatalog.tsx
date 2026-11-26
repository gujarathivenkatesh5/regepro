import { useMemo, useState } from "react";
import { AudioLines, Clapperboard, Cloud, Database, Image as ImageIcon, KeyRound, Layers, MessageSquareText, Search, Server, Wrench, Zap, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { CATALOG_GROUPS, STATUS_LABEL, authLabel, canAddKey, filterCatalog, groupCounts, integrationStatus, providerCapabilities, providerGroup, type CatalogGroup, type CatalogProvider } from "@/lib/ai-catalog";
import { cn } from "@/lib/utils";

const GROUP_ICON: Record<CatalogGroup, LucideIcon> = {
  language: MessageSquareText, aggregator: Layers, inference: Zap, cloud: Cloud, self_hosted: Server,
  image: ImageIcon, audio: AudioLines, video: Clapperboard, embeddings: Database, custom: Wrench,
};
const PAGE = 24;

/** Searchable, categorised provider picker shared by the admin and business AI hubs. */
export function ProviderCatalog({ providers, keyCounts, onAddKey, onSetup, setupLabel = "Set up" }: {
  providers: CatalogProvider[];
  keyCounts: Record<string, number>;
  onAddKey: (p: CatalogProvider) => void;
  /** Offered for providers that need an address first (e.g. self-hosted); omit to hide. */
  onSetup?: ((p: CatalogProvider) => void) | undefined;
  setupLabel?: string;
}) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<CatalogGroup | "all">("all");
  const [onlyReady, setOnlyReady] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const counts = useMemo(() => groupCounts(providers), [providers]);
  const list = useMemo(() => filterCatalog(providers, q, group, onlyReady), [providers, q, group, onlyReady]);
  const ready = providers.filter(canAddKey).length;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search providers" className="pl-9" placeholder={`Search ${providers.length} providers — e.g. Claude, Groq, OpenRouter`} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground"><Switch checked={onlyReady} onCheckedChange={(c) => { setOnlyReady(c); setLimit(PAGE); }} aria-label="Only providers ready for keys" /> Ready for keys ({ready})</label>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Provider categories">
        <GroupChip active={group === "all"} onClick={() => setGroup("all")} label="All" count={providers.length} />
        {CATALOG_GROUPS.filter((g) => counts[g.id] > 0).map((g) => <GroupChip key={g.id} active={group === g.id} onClick={() => { setGroup(g.id); setLimit(PAGE); }} label={g.label} count={counts[g.id]} icon={GROUP_ICON[g.id]} />)}
      </div>
      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No provider matches.{onlyReady ? " Turn off “Ready for keys” to see catalogue listings too." : ""}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {list.slice(0, limit).map((p) => <ProviderCard key={p.id} p={p} keys={keyCounts[p.id] ?? 0} onAddKey={onAddKey} onSetup={onSetup} setupLabel={setupLabel} />)}
        </ul>
      )}
      {list.length > limit && <Button variant="glass" size="sm" className="justify-self-center" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit})</Button>}
    </div>
  );
}

function GroupChip({ active, onClick, label, count, icon: Icon }: { active: boolean; onClick: () => void; label: string; count: number; icon?: LucideIcon }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={cn("flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground")}>
      {Icon ? <Icon className="size-3.5" /> : null}{label}<span className="opacity-70">{count}</span>
    </button>
  );
}

function ProviderMark({ p }: { p: CatalogProvider }) {
  const Icon = GROUP_ICON[providerGroup(p)];
  const initials = p.name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-sm font-semibold text-secondary-foreground" aria-hidden>
      {initials || <Icon className="size-4" />}
      <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full border border-border bg-background"><Icon className="size-3 text-muted-foreground" /></span>
    </span>
  );
}

function ProviderCard({ p, keys, onAddKey, onSetup, setupLabel }: { p: CatalogProvider; keys: number; onAddKey: (p: CatalogProvider) => void; onSetup?: ((p: CatalogProvider) => void) | undefined; setupLabel: string }) {
  const status = integrationStatus(p);
  const caps = providerCapabilities(p);
  const addable = canAddKey(p);
  return (
    <li className={cn("flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-sm", !addable && "opacity-80")}>
      <div className="flex items-start gap-3">
        <ProviderMark p={p} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={p.name}>{p.name}</p>
          <p className="text-xs text-muted-foreground">{authLabel(p)}</p>
        </div>
        {keys > 0 && <Badge variant="secondary" className="shrink-0">{keys} {keys === 1 ? "key" : "keys"}</Badge>}
      </div>
      {p.notes ? <p className="line-clamp-2 text-xs text-muted-foreground">{p.notes}</p> : null}
      <div className="flex flex-wrap gap-1">{caps.slice(0, 4).map((c) => <span key={c} className="rounded-md bg-secondary/60 px-1.5 py-0.5 text-[11px] text-secondary-foreground">{c}</span>)}</div>
      <div className="mt-auto flex items-center gap-2 pt-1">
        <span className={cn("text-xs", status === "native" || status === "compatible" ? "text-primary" : "text-muted-foreground")}>{STATUS_LABEL[status]}</span>
        <span className="ml-auto" />
        {addable ? <Button size="sm" variant="hero" onClick={() => onAddKey(p)}><KeyRound /> Add key</Button>
          : status === "setup" && onSetup ? <Button size="sm" variant="glass" onClick={() => onSetup(p)}>{setupLabel}</Button>
          : <span className="text-[11px] text-muted-foreground">Needs an address first</span>}
      </div>
    </li>
  );
}
