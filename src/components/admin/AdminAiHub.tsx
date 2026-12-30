// Master Admin AI platform: two areas — the Provider Hub (directory, connections, keys, models, health, logs)
// and Setup & Configuration (defaults, routing, fallback, per-business access, policy). Each setting lives in one place.
import { useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { aiSectionIcon } from "@/lib/nav-icons";
import { AiCataloguePanel, AiOnboardingPolicyPanel, AiPlatformOverviewPanel, AiUsagePanel } from "@/components/admin/AiHubPanels";
import { AiProvidersPanel } from "@/components/admin/GrowthAdminPanels";
import { AiLogManagementPanel } from "@/components/admin/DataManagementPanels";
import { AiPlayground } from "@/components/ai/AiPlayground";
import { ProviderDirectory } from "@/components/admin/ai/ProviderDirectory";
import { AiDiagnostics } from "@/components/admin/ai/AiDiagnostics";
import { AiAccessManagement } from "@/components/admin/ai/AiAccessManagement";
import { ModelSpeedSelection } from "@/components/admin/ai/ModelSpeedSelection";
import { AdminCustomAiPolicyEditor } from "@/components/ai/CustomAiPolicyEditor";

export const ADMIN_AI_AREAS = [
  { id: "hub", label: "AI Provider Hub", sections: [
    { id: "overview", label: "Overview", hint: "Health, spend and requests across the platform." },
    { id: "speed", label: "Fastest model", hint: "Live latency ranking, strict single-model lock, and one-click speed checks." },
    { id: "directory", label: "Provider directory", hint: "Every known provider with its connection type. Search, filter and open its docs." },
    { id: "connected", label: "Connected providers & keys", hint: "Saved providers, encrypted API keys, model discovery and model tests." },
    { id: "saved", label: "Saved provider records", hint: "Provider records in the database, including custom providers." },
    { id: "diagnostics", label: "Connection health", hint: "What currently stops AI from working, and how to fix it." },
    { id: "playground", label: "Model testing", hint: "Try any saved key and model with your own prompt and see full diagnostics." },
    { id: "logs", label: "Provider logs", hint: "Requests, tokens, costs and errors; log retention." },
  ] },
  { id: "setup", label: "AI Setup & Configuration", sections: [
    { id: "access", label: "AI Access Management", hint: "Turn Hybrid, BYOK and Admin-Managed AI on or off per account type, and assign each business its mode." },
    { id: "winners", label: "Active winners", hint: "See which single fastest model Master Admin, public visitors, and every business are currently using." },
    { id: "schedule", label: "Auto-check schedule", hint: "Configure frequent speed-check intervals (5 min to 24 hr), success-rate thresholds, and run checks by scope." },
    { id: "custom_policy", label: "Custom logic", hint: "Customize selection algorithms, scoring weights, latency caps, pool size, timeouts, and per-feature overrides." },
    { id: "routing", label: "Models, routing & fallback", hint: "Default models per task, backup model and key strategy are set on each provider under Connected providers." },
    { id: "permissions", label: "Business AI settings & permissions", hint: "Per-business AI mode, limits and hub permissions." },
    { id: "general", label: "General configuration", hint: "AI setup policy for new businesses." },
  ] },
] as const;
type SectionId = (typeof ADMIN_AI_AREAS)[number]["sections"][number]["id"];

export function AdminAiHub({ canManage, onOpenAccess, selectedSection, onSectionChange }: { canManage: boolean; onOpenAccess?: (() => void) | undefined; selectedSection?: string | undefined; onSectionChange?: ((section: string) => void) | undefined }) {
  const [localSection, setLocalSection] = useState<SectionId>("overview");
  const [clearSignal, setClearSignal] = useState(0);
  const section = ADMIN_AI_AREAS.flatMap((a) => [...a.sections]).find((s) => s.id === selectedSection)?.id ?? localSection;
  const setSection = (next: SectionId) => { setLocalSection(next); onSectionChange?.(next); };
  if (!canManage) return <AiLogManagementPanel openClearSignal={clearSignal} />;
  const meta = ADMIN_AI_AREAS.flatMap((a) => a.sections as readonly { id: SectionId; label: string; hint: string }[]).find((s) => s.id === section) ?? ADMIN_AI_AREAS[0].sections[0];
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <nav aria-label="AI platform sections" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      {ADMIN_AI_AREAS.map((a) => <div key={a.id} className="min-w-0 overflow-hidden rounded-xl border bg-card p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{a.label}</p>
        <div className="flex flex-wrap gap-1.5">
          {a.sections.map((s) => {
            const Icon = aiSectionIcon(s.id);
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setSection(s.id)}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-pill border px-3 py-1.5 text-left text-xs leading-snug transition-colors sm:text-sm ${active ? "border-primary bg-primary/15 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                <Icon className="size-3.5 shrink-0 opacity-80" aria-hidden />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>)}
    </nav>
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold">{meta.label}</h2>
        <p className="text-sm text-muted-foreground">{meta.hint}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0 text-destructive hover:border-destructive/40 hover:bg-destructive-container hover:text-destructive"
        onClick={() => {
          setSection("logs");
          setClearSignal((n) => n + 1);
        }}
      >
        <Eraser className="size-4" /> Clear AI logs
      </Button>
    </div>
    {section === "overview" && <div className="grid min-w-0 grid-cols-1 gap-4"><AiDiagnostics /><AiPlatformOverviewPanel /></div>}
    {section === "speed" && <ModelSpeedSelection view="all" />}
    {section === "winners" && <ModelSpeedSelection view="winners" />}
    {section === "schedule" && <div className="grid min-w-0 grid-cols-1 gap-4"><ModelSpeedSelection view="schedule" /><AdminCustomAiPolicyEditor /></div>}
    {section === "custom_policy" && <AdminCustomAiPolicyEditor />}
    {section === "directory" && <ProviderDirectory onConnect={() => setSection("connected")} />}
    {section === "routing" && <ModelSpeedSelection view="all" />}
    {(section === "connected" || section === "routing") && <AiProvidersPanel />}
    {section === "saved" && <AiCataloguePanel />}
    {section === "diagnostics" && <AiDiagnostics />}
    {section === "playground" && <AiPlayground scope="platform" />}
    {section === "logs" && <div className="grid min-w-0 grid-cols-1 gap-4"><AiLogManagementPanel openClearSignal={clearSignal} /><AiUsagePanel /></div>}
    {section === "permissions" && <div className="min-w-0 rounded-xl border bg-card p-5 text-sm">
      <p className="text-muted-foreground">Assign AI modes (Hybrid, BYOK, Admin-Managed) under AI Access Management. Limits, allowed models and hub permissions live in Access Control next to every other permission.</p>
      {onOpenAccess
        ? <Button type="button" className="mt-3" onClick={onOpenAccess}>Open Access Control</Button>
        : <p className="mt-3 text-xs text-muted-foreground">Ask a Master Admin (or an admin with access-management permission) to open Access Control and edit these permissions.</p>}
    </div>}
    {section === "general" && <AiOnboardingPolicyPanel />}
    {section === "access" && <AiAccessManagement />}
  </div>;
}
