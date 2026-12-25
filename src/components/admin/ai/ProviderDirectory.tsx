// Searchable provider directory built from the central registry. Directory-only entries say plainly what they need.
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PROVIDER_REGISTRY, filterRegistry, type RegistryCategory } from "@/lib/ai/provider-registry";

const CATEGORY_LABEL: Record<RegistryCategory, string> = {
  first_party: "Model providers", inference: "Inference", cloud: "Cloud & enterprise", aggregator: "Gateways",
  self_hosted: "Self-hosted", image: "Image", audio: "Speech & audio", video: "Video", embeddings: "Embeddings", search: "Search",
};
const INTEGRATION_LABEL = { native: "Native", compatible: "OpenAI compatible", listed: "Directory only" } as const;
const PAGE = 18;

export function ProviderDirectory({ onConnect }: { onConnect?: (() => void) | undefined }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [integration, setIntegration] = useState("");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => filterRegistry(PROVIDER_REGISTRY, { search, category, integration }), [search, category, integration]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <Input aria-label="Search providers" placeholder="Search providers" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
      <select aria-label="Category" className={sel} value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
        <option value="">All categories</option>
        {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <select aria-label="Integration" className={sel} value={integration} onChange={(e) => { setIntegration(e.target.value); setPage(0); }}>
        <option value="">Any integration</option>
        {Object.entries(INTEGRATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    <p className="text-sm text-muted-foreground">{rows.length} providers. "Native" and "OpenAI compatible" providers can be connected with an API key; "Directory only" ones need extra setup and can't be called yet.</p>
    {shown.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No provider matches these filters.</p> :
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {shown.map((p) => <li key={p.slug} className="grid min-w-0 gap-2 overflow-hidden rounded-xl border bg-card p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <h3 className="truncate font-medium">{p.name}</h3>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${p.integration === "listed" ? "bg-muted text-muted-foreground" : "bg-primary/15 text-foreground"}`}>{INTEGRATION_LABEL[p.integration]}</span>
        </div>
        <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[p.category]} · {p.capabilities.join(", ")}</p>
        {p.baseUrl && <p className="truncate font-mono text-xs text-muted-foreground" title={p.baseUrl}>{p.baseUrl}</p>}
        {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
        <div className="mt-auto flex flex-wrap gap-2">
          {p.integration !== "listed" && onConnect && <Button size="sm" onClick={onConnect}>Add key</Button>}
          <Button size="sm" variant="outline" asChild><a href={p.docsUrl} target="_blank" rel="noreferrer">Docs</a></Button>
        </div>
      </li>)}
    </ul>}
    {pages > 1 && <div className="flex items-center justify-between text-sm">
      <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-muted-foreground">Page {page + 1} of {pages}</span>
      <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
  </div>;
}
