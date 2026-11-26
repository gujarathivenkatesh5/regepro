// Master Admin AI Provider Hub, split into clear sections instead of one long page.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AiCataloguePanel, AiOnboardingPolicyPanel, AiPlatformOverviewPanel, AiUsagePanel } from "@/components/admin/AiHubPanels";
import { AiProvidersPanel } from "@/components/admin/GrowthAdminPanels";
import { AiLogManagementPanel } from "@/components/admin/DataManagementPanels";
import { AiPlayground } from "@/components/ai/AiPlayground";

const SECTIONS = [
  { id: "overview", label: "Overview", hint: "Health, spend and requests across the platform." },
  { id: "connected", label: "Connected providers, keys & models", hint: "Platform providers, encrypted keys, model discovery, tests and routing." },
  { id: "directory", label: "Provider directory", hint: "Every known provider and gateway; set one up before adding a key." },
  { id: "playground", label: "API Playground", hint: "Test any saved platform key and model with custom prompts and inspect full diagnostics." },
  { id: "usage", label: "Usage & logs", hint: "Requests, tokens, costs and errors; log retention." },
  { id: "permissions", label: "AI permissions", hint: "Who may use own keys, platform AI or nothing — per business." },
  { id: "settings", label: "Settings", hint: "New-business AI setup policy." },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

export function AdminAiHub({ canManage, onOpenAccess }: { canManage: boolean; onOpenAccess?: (() => void) | undefined }) {
  const [section, setSection] = useState<Section>("overview");
  if (!canManage) return <AiLogManagementPanel />;
  const meta = SECTIONS.find((s) => s.id === section)!;
  return <div className="grid gap-4">
    <nav aria-label="AI Provider Hub sections" className="flex flex-wrap gap-1.5">
      {SECTIONS.map((s) => <button key={s.id} type="button" aria-current={section === s.id ? "page" : undefined} onClick={() => setSection(s.id)}
        className={`rounded-full border px-3 py-1.5 text-sm ${section === s.id ? "border-primary bg-primary/15 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{s.label}</button>)}
    </nav>
    <p className="text-sm text-muted-foreground">{meta.hint}</p>
    {section === "overview" && <AiPlatformOverviewPanel />}
    {section === "connected" && <AiProvidersPanel />}
    {section === "directory" && <AiCataloguePanel />}
    {section === "playground" && <AiPlayground scope="platform" />}
    {section === "usage" && <div className="grid gap-4"><AiUsagePanel /><AiLogManagementPanel /></div>}
    {section === "permissions" && <div className="glass rounded-2xl p-5 text-sm"><h2 className="text-lg font-semibold">AI per business</h2>
      <p className="mt-1 text-muted-foreground">Each business has one AI mode: own keys only, platform AI, own keys with platform backup, or AI off — plus hub permissions and limits. They live in Access Control next to every other permission, so there is one place to change them.</p>
      {onOpenAccess && <Button className="mt-3" variant="glass" onClick={onOpenAccess}>Open Access Control</Button>}</div>}
    {section === "settings" && <AiOnboardingPolicyPanel />}
  </div>;
}
