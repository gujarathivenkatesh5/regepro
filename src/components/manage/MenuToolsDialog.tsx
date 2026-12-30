import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { getBusinessType } from "@/lib/business-types";
import {
  buildMenuToolOverrides,
  CATEGORY_MODULE_TOOLS,
  OPTIONAL_TOOLS,
} from "@/lib/category-features";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { evaluateFeatureApplicability, customerWordForContext } from "@/lib/feature-registry";
import { catalogueWord } from "@/lib/operations";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

/** Lets the owner show or hide optional dashboard tools on top of the defaults for their business type. */
export function MenuToolsDialog({
  businessId,
  businessType,
  industryCategory,
  operatingStructures,
  services,
  overrides,
  open,
  onOpenChange,
}: {
  businessId: string;
  businessType: string;
  industryCategory?: string | null | undefined;
  operatingStructures?: readonly string[] | null | undefined;
  services?: readonly { name?: string | null; service_category?: string | null }[] | null | undefined;
  overrides: unknown;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const baseCtx = {
    businessType,
    industryCategory,
    operatingStructures,
    services,
  };
  const tools = [...OPTIONAL_TOOLS, ...CATEGORY_MODULE_TOOLS].map((tool) => {
    const suggestedEval = evaluateFeatureApplicability(tool.id, { ...baseCtx, toolOverrides: {} });
    const currentEval = evaluateFeatureApplicability(tool.id, {
      ...baseCtx,
      toolOverrides: overrides,
    });
    const localizedLabel =
      tool.id === "menu" ? `${catalogueWord(businessType).title} & items` : tool.label;
    return {
      ...tool,
      label: localizedLabel,
      suggested: suggestedEval.defaultEnabled,
      current: currentEval.applicable && (currentEval.ownerOverride ?? currentEval.defaultEnabled),
      reason: suggestedEval.reason,
    };
  });
  const currentSnapshot = JSON.stringify(tools.map((tool) => [tool.id, tool.current]));
  const [shown, setShown] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(tools.map((tool) => [tool.id, tool.current])),
  );
  useEffect(() => {
    setShown(Object.fromEntries(tools.map((tool) => [tool.id, tool.current])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSnapshot, open]);
  const [busy, setBusy] = useState(false);
  const type = getBusinessType(businessType);

  async function save() {
    setBusy(true);
    const { error } = await supabase
      .from("businesses")
      .update({
        tool_overrides: buildMenuToolOverrides(tools, shown, overrides) as NonNullable<Json>,
      })
      .eq("id", businessId);
    setBusy(false);
    if (error) {
      toast.error("Could not save your menu. Please try again.");
      return;
    }
    toast.success("Menu updated");
    await invalidateBusinessConfig(qc, businessId, ["tools"]);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Choose your tools</DialogTitle>
          <DialogDescription>
            Suggested for{" "}
            <CategoryIcon id={type.id} className="inline size-4 align-[-2px] text-primary" />{" "}
            {type.label}. Switched-off tools stay hidden from your sidebar until you turn them back
            on here. Reviews, feedback, leads,{" "}
            {customerWordForContext({ businessType, industryCategory }).many.toLowerCase()} and
            settings are always shown.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {tools.map((t) => (
            <li
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/60 px-3.5 py-2.5 transition-colors hover:bg-muted/20"
            >
              <label htmlFor={`tool-${t.id}`} className="min-w-0 flex-1 cursor-pointer text-sm leading-snug">
                <span className="font-medium">{t.label}</span>
                {!t.suggested && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Not usually needed for this business type
                  </span>
                )}
              </label>
              <Switch
                id={`tool-${t.id}`}
                className="shrink-0"
                checked={!!shown[t.id]}
                onCheckedChange={(v) => setShown({ ...shown, [t.id]: v })}
              />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() =>
              setShown(Object.fromEntries(tools.map((tool) => [tool.id, tool.suggested])))
            }
          >
            Use suggested
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
