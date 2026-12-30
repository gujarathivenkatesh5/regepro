import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowUpRight, Lock, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SectionCard } from "@/components/manage/shared";
import {
  getBusinessCapabilities,
  saveBusinessCapability,
} from "@/lib/industry-capabilities.functions";
import type { CapabilityKey } from "@/lib/industry-capabilities";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import type { ModuleScreenProps } from "@/components/ops/registry";

export function IndustryModuleSetupPanel({
  businessId,
  onOpenTab,
}: {
  businessId: string;
  onOpenTab?: (tab: string) => void;
}) {
  const qc = useQueryClient();
  const loadFn = useServerFn(getBusinessCapabilities);
  const saveFn = useServerFn(saveBusinessCapability);

  const q = useQuery({
    queryKey: ["business-capabilities", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const d = q.data;
  if (q.error) {
    return (
      <div
        role="alert"
        className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm"
      >
        <span>Could not load industry modules.</span>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (!d) return <div className="glass h-40 animate-pulse rounded-2xl" />;

  const groups = ["Food & Hospitality", "Studio & Assets", "Core Operations"] as const;

  return (
    <div className="space-y-4">
      <div className="alert-clear-info flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
        <div className="flex items-center gap-2">
          <Settings2 className="size-4 shrink-0" />
          <span>
            Active industry:{" "}
            <strong className="capitalize">{d.businessType.replace(/_/g, " ")}</strong>. Changes
            save directly to the database and immediately update your sidebar, direct URL access,
            and server API permissions.
          </span>
        </div>
      </div>

      {groups.map((grp) => {
        const items = d.items.filter((i) => i.group === grp);
        return (
          <SectionCard key={grp} title={grp}>
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((cap) => (
                <div
                  key={cap.key}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs ${
                    cap.enabled ? "border-primary/40 bg-primary/5" : "border-border bg-card"
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold">{cap.label}</p>
                      {cap.foodLocked && (
                        <Badge variant="outline" className="text-[10px]">
                          <Lock className="mr-1 size-2.5" /> Food businesses only
                        </Badge>
                      )}
                      {cap.isMandatory && (
                        <Badge variant="secondary" className="text-[10px]">
                          Required
                        </Badge>
                      )}
                    </div>
                    <p className="text-muted-foreground">{cap.description}</p>
                    {cap.enabled && onOpenTab && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-1 min-h-6 px-1.5 text-[11px] text-primary"
                        onClick={() => onOpenTab(cap.setupTab)}
                      >
                        Open setup <ArrowUpRight className="size-3" />
                      </Button>
                    )}
                  </div>
                  <Switch
                    className="shrink-0"
                    checked={cap.enabled}
                    disabled={!cap.allowOwnerToggle}
                    onCheckedChange={(checked) =>
                      void saveFn({
                        data: {
                          businessId,
                          capabilityKey: cap.key as CapabilityKey,
                          enabled: checked,
                        },
                      })
                        .then(() => {
                          toast.success(`${cap.label} ${checked ? "enabled" : "disabled"}`);
                          return invalidateBusinessConfig(qc, businessId, ["capabilities"]);
                        })
                        .catch((e) =>
                          toast.error(e instanceof Error ? e.message : "Could not update module"),
                        )
                    }
                  />
                </div>
              ))}
            </div>
          </SectionCard>
        );
      })}
    </div>
  );
}

export function IndustrySetupScreen(props: ModuleScreenProps) {
  return (
    <IndustryModuleSetupPanel
      businessId={props.businessId}
      {...(props.onNavigate ? { onOpenTab: props.onNavigate } : {})}
    />
  );
}
