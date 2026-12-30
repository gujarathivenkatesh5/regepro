import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { Bot, Clock, Compass, Copy, ExternalLink, History, Link2, Search, Settings2, ShieldCheck } from "lucide-react";
import { isAccessQuestion, searchSettings, settingHref } from "@/lib/settings-registry";
import type { BusinessFeatureContext } from "@/lib/feature-registry";
import { AdminAssistant } from "@/components/access/AdminAssistant";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { copyText } from "@/components/ids/RecordIdBadge";
import { searchRecords, type SearchHit } from "@/lib/quick-nav.functions";
import { entityLabel, formatPublicId, type EntityType } from "@/lib/public-ids";
import { absoluteUrl, recordPath } from "@/lib/route-builder";
import { invitationOrigin } from "@/lib/public-origin";

type Recent = { public_id: string; entity_type: string; label: string; at: number; hits?: number };
const RECENT_KEY = "qnav.recent.v1";
const HISTORY_KEY = "qnav.history.v1";

function readJson<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}

const SHORTCUTS: { label: string; to?: string; href?: string; admin?: boolean; keywords: string }[] = [
  { label: "Customer Loyalty Wallet", to: "/wallet", keywords: "wallet switch cards stamps rewards pass" },
  { label: "My businesses", to: "/dashboard", keywords: "business search dashboard switch" },
  { label: "My activated business QR", to: "/my-qr", keywords: "qr activated standalone business" },
  { label: "Staff workspaces", to: "/work", keywords: "staff work shift check in attendance" },
  { label: "Agencies & enterprises", to: "/organizations", keywords: "agency enterprise search organizations switch" },
  { label: "Affiliate programme", to: "/affiliate", keywords: "affiliate referral commission payout" },
  { label: "Account, security & theme", to: "/account", keywords: "account password theme light dark mobile" },
  { label: "API & Integrations Center", to: "/api-center", keywords: "api center integrations" },
  { label: "Place ID Finder", to: "/api-center?tab=places", keywords: "place id finder google maps location" },
  { label: "API credentials", to: "/api-center?tab=credentials", keywords: "api keys credentials secrets" },
  { label: "Integration health", to: "/api-center?tab=health", keywords: "health status api logs errors" },
  { label: "Webhook manager", to: "/api-center?tab=categories", keywords: "webhooks" },
  { label: "ID lookup & URL builder", to: "/api-center?tab=tools", keywords: "id lookup url builder route directory" },
  { label: "Route directory", to: "/api-center?tab=tools", keywords: "routes directory pages" },
  { label: "Developer shortcuts", to: "/api-center?tab=shortcuts", keywords: "developer console shortcuts" },
  { label: "Admin Control Tower", to: "/admin", admin: true, keywords: "admin overview switch console" },
  { label: "Customer Wallet Management", to: "/admin?tab=wallets", admin: true, keywords: "wallets stamp cards visit packs vouchers manage" },
  { label: "Apple & Google Digital Wallets", to: "/admin?tab=digital_wallets", admin: true, keywords: "apple google digital wallet pass" },
  { label: "Bulk QR Distribution", to: "/admin/bulk-qr", admin: true, keywords: "bulk qr distribution inventory leads" },
  { label: "Smart Connect (QR & NFC)", to: "/admin/smart-connect", admin: true, keywords: "smart connect qr nfc tags" },
  { label: "Growth & Revenue (Vouchers & Coupons)", to: "/admin?tab=growth", admin: true, keywords: "vouchers coupons discount promos growth" },
  { label: "Permission Center", to: "/admin?tab=access", admin: true, keywords: "permissions access control" },
  { label: "Google Cloud Console", href: "https://console.cloud.google.com/", keywords: "google cloud console" },
  { label: "Google API Credentials", href: "https://console.cloud.google.com/apis/credentials", keywords: "google api credentials keys" },
  { label: "Google Maps Platform", href: "https://console.cloud.google.com/google/maps-apis", keywords: "google maps platform" },
  { label: "Google Business Profile", href: "https://business.google.com/", keywords: "google business profile" },
  { label: "Google OAuth settings", href: "https://console.cloud.google.com/auth/overview", keywords: "google oauth settings" },
];

export function QuickNav({ isAdmin }: { isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [recent, setRecent] = useState<Recent[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const navigate = useNavigate();
  const search = useServerFn(searchRecords);
  const { pathname } = useLocation();
  const currentBusiness = /^\/manage\/([A-Z0-9]{10}|[A-Z0-9]{6})(?:\/|$)/.exec(pathname)?.[1] ?? null;
  const [assistant, setAssistant] = useState<{ open: boolean; q: string }>({ open: false, q: "" });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (open) { setRecent(readJson(RECENT_KEY, [])); setHistory(readJson(HISTORY_KEY, [])); } }, [open]);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);

  const { data, isFetching, error } = useQuery({
    queryKey: ["quick-nav", debounced],
    enabled: open && debounced.length >= 2,
    queryFn: () => search({ data: { q: debounced } }),
    staleTime: 30_000,
  });

  const hits: SearchHit[] = useMemo(() => {
    const list = [...(data?.hits ?? [])];
    const ex = data?.exact;
    if (ex && !list.some((h) => h.public_id === ex.public_id)) list.unshift({ entity_type: ex.entity_type, public_id: ex.public_id, label: ex.label ?? entityLabel(ex.entity_type), sublabel: ex.legacy ? "Matched an older ID" : "Exact ID", business_id: ex.business_id });
    return list;
  }, [data]);

  const remember = (h: { public_id: string; entity_type: string; label: string }) => {
    const prev = readJson<Recent[]>(RECENT_KEY, []);
    const old = prev.find((r) => r.public_id === h.public_id);
    const next = [{ ...h, at: Date.now(), hits: (old?.hits ?? 0) + 1 }, ...prev.filter((r) => r.public_id !== h.public_id)].slice(0, 30);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    if (debounced) localStorage.setItem(HISTORY_KEY, JSON.stringify([debounced, ...readJson<string[]>(HISTORY_KEY, []).filter((s) => s !== debounced)].slice(0, 10)));
  };

  const openRecord = (h: { public_id: string; entity_type: string; label: string }) => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    remember(h);
    setOpen(false);
    void navigate({ href: recordPath(h.entity_type as EntityType, h.public_id) });
  };

  const qc = useQueryClient();
  const frequent = [...recent].sort((a, b) => (b.hits ?? 0) - (a.hits ?? 0)).slice(0, 4);
  const currentCtx = useMemo<BusinessFeatureContext | undefined>(() => {
    if (!currentBusiness) return undefined;
    const caps = qc.getQueryData<{
      businessType?: string;
      industryCategory?: string | null;
      operatingStructures?: string[];
      toolOverrides?: unknown;
      overrides?: Record<string, boolean>;
      defaults?: Record<string, boolean>;
    }>(["business-capabilities", currentBusiness]);
    if (!caps?.businessType) return undefined;
    return {
      businessType: caps.businessType,
      industryCategory: caps.industryCategory,
      operatingStructures: caps.operatingStructures,
      toolOverrides: caps.toolOverrides,
      capabilityOverrides: caps.overrides,
      industryCapabilityDefaults: caps.defaults,
    };
  }, [currentBusiness, qc, open]);
  const settings = q.trim().length >= 2 ? searchSettings(q, { isAdmin, limit: 6, ctx: currentCtx }).map((st) => ({ st, href: settingHref(st, currentBusiness) })) : [];
  const shortcuts = SHORTCUTS.filter((s) => (!s.admin || isAdmin) && (!q || `${s.label} ${s.keywords}`.toLowerCase().includes(q.toLowerCase())));

  const Row = ({ h, icon }: { h: { public_id: string; entity_type: string; label: string; sublabel?: string }; icon: ReactNode }) => {
    const path = recordPath(h.entity_type as EntityType, h.public_id);
    return (
      <CommandPrimitive.Item value={`rec-${h.public_id}`} onSelect={() => openRecord(h)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm aria-selected:bg-accent">
        {icon}
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{h.label || entityLabel(h.entity_type)}</div>
          <div className="truncate text-xs text-muted-foreground">{entityLabel(h.entity_type)} · <span className="font-mono">{formatPublicId(h.public_id)}</span>{h.sublabel ? ` · ${h.sublabel}` : ""}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Copy ID" onClick={(e) => { e.stopPropagation(); void copyText(h.public_id, "ID copied"); }}><Copy className="h-3.5 w-3.5" /></Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Copy link" onClick={(e) => { e.stopPropagation(); void copyText(absoluteUrl(invitationOrigin(), path), "Link copied"); }}><Link2 className="h-3.5 w-3.5" /></Button>
          <Button asChild variant="ghost" size="icon" className="h-8 w-8"><a href={path} target="_blank" rel="noopener" aria-label="Open in new tab" onClick={(e) => { e.stopPropagation(); remember(h); }}><ExternalLink className="h-3.5 w-3.5" /></a></Button>
        </div>
      </CommandPrimitive.Item>
    );
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-8.5 gap-2 rounded-lg border-border bg-surface-alt px-3 text-xs font-normal text-muted-foreground hover:border-foreground/25 hover:bg-surface-container hover:text-foreground"
        onClick={() => setOpen(true)}
        aria-label="Quick navigation (Ctrl+K)"
        title="Search records, IDs and shortcuts (Ctrl+K)"
      >
        <Search className="size-4" />
        <span className="hidden md:inline">Search...</span>
        <kbd className="hidden rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground md:inline">
          Ctrl K
        </kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-2xl overflow-hidden p-0"
          onOpenAutoFocus={(e) => {
            if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
              e.preventDefault();
            }
          }}
        >
          <DialogTitle className="sr-only">Quick navigation</DialogTitle>
          <CommandPrimitive shouldFilter={false} className="flex flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3 pr-12">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <CommandPrimitive.Input value={q} onValueChange={setQ} placeholder="Search records, settings, permissions — or ask a question…" className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm" />
              {isFetching && <span className="shrink-0 text-xs text-muted-foreground">Searching…</span>}
            </div>
            <CommandPrimitive.List className="max-h-[60dvh] overflow-y-auto p-2">
              {error && <div className="px-2 py-3 text-sm text-destructive">Search failed. Try again.</div>}
              {debounced.length >= 2 && !isFetching && hits.length === 0 && !error && (
                <div className="px-2 py-3 text-sm text-muted-foreground">No records you can access match “{debounced}”.</div>
              )}
              {hits.length > 0 && (
                <CommandPrimitive.Group heading="Records" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {hits.map((h) => <Row key={h.public_id} h={h} icon={<Compass className="h-4 w-4 text-muted-foreground" />} />)}
                </CommandPrimitive.Group>
              )}
              {!q && frequent.length > 0 && (
                <CommandPrimitive.Group heading="Frequently opened" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {frequent.map((h) => <Row key={`f-${h.public_id}`} h={h} icon={<Compass className="h-4 w-4 text-muted-foreground" />} />)}
                </CommandPrimitive.Group>
              )}
              {!q && recent.length > 0 && (
                <CommandPrimitive.Group heading="Recent records" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {recent.slice(0, 6).map((h) => <Row key={`r-${h.public_id}`} h={h} icon={<Clock className="h-4 w-4 text-muted-foreground" />} />)}
                </CommandPrimitive.Group>
              )}
              {!q && history.length > 0 && (
                <CommandPrimitive.Group heading="Search history" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {history.map((s) => (
                    <CommandPrimitive.Item key={`h-${s}`} value={`hist-${s}`} onSelect={() => setQ(s)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm aria-selected:bg-accent">
                      <History className="h-4 w-4 text-muted-foreground" /> {s}
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              )}
              {q.trim().length >= 3 && (
                <CommandPrimitive.Group heading="Ask" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  <CommandPrimitive.Item value="ask-assistant" onSelect={() => { setOpen(false); setAssistant({ open: true, q: q.trim() }); }} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm aria-selected:bg-accent">
                    <Bot className="h-4 w-4 text-primary" /><span className="flex-1">{isAccessQuestion(q) ? "Explain why this is blocked" : "Ask the admin assistant"}: “{q.trim()}”</span>
                  </CommandPrimitive.Item>
                </CommandPrimitive.Group>
              )}
              {settings.length > 0 && (
                <CommandPrimitive.Group heading="Settings" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {settings.map(({ st, href }) => (
                    <CommandPrimitive.Item key={st.id} value={`set-${st.id}`} disabled={!href} onSelect={() => { if (!href) return; setOpen(false); navigate({ href }); }} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm aria-selected:bg-accent data-[disabled=true]:opacity-60">
                      {st.kind === "permission" ? <ShieldCheck className="h-4 w-4 text-muted-foreground" /> : <Settings2 className="h-4 w-4 text-muted-foreground" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{st.title}</div>
                        <div className="truncate text-xs text-muted-foreground">{st.section} · {st.kind === "entitlement" ? "Plan entitlement" : st.kind === "permission" ? "Permission" : "Setting"} · {href ? st.who : "Open a business first"}</div>
                      </div>
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              )}
              {shortcuts.length > 0 && (
                <CommandPrimitive.Group heading="Quick access" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground">
                  {shortcuts.map((s) => (
                    <CommandPrimitive.Item key={s.label} value={`sc-${s.label}`} onSelect={() => {
                      setOpen(false);
                      if (s.href) window.open(s.href, "_blank", "noopener,noreferrer");
                      else if (s.to) navigate({ href: s.to });
                    }} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm aria-selected:bg-accent">
                      {s.href ? <ExternalLink className="h-4 w-4 text-muted-foreground" /> : <Compass className="h-4 w-4 text-muted-foreground" />}
                      <span className="flex-1">{s.label}</span>
                      {s.href && <span className="text-xs text-muted-foreground">opens in new tab</span>}
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              )}
            </CommandPrimitive.List>
          </CommandPrimitive>
        </DialogContent>
      </Dialog>
      {assistant.open && <AdminAssistant key={assistant.q} open={assistant.open} onOpenChange={(o) => setAssistant((a) => ({ ...a, open: o }))} businessId={currentBusiness} initial={assistant.q} />}
    </>
  );
}
