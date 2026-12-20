import { useState } from "react";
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
  CATEGORY_MODULE_TOOLS,
  defaultHiddenTools,
  OPTIONAL_TOOLS,
  overridesFor,
  toolVisible,
} from "@/lib/category-features";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

/** Lets the owner show or hide optional dashboard tools on top of the defaults for their business type. */
export function MenuToolsDialog({
  businessId,
  businessType,
  overrides,
  open,
  onOpenChange,
}: {
  businessId: string;
  businessType: string;
  overrides: unknown;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const hidden = defaultHiddenTools(businessType);
  const tools = [
    ...OPTIONAL_TOOLS.map((tool) => ({ ...tool, suggested: !hidden.includes(tool.id) })),
    ...CATEGORY_MODULE_TOOLS.map((tool) => ({
      ...tool,
      suggested: toolVisible(businessType, tool.id, {}),
    })),
  ];
  const [shown, setShown] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      tools.map((tool) => [tool.id, toolVisible(businessType, tool.id, overrides)]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const type = getBusinessType(businessType);

  async function save() {
    setBusy(true);
    const { error } = await supabase
      .from("businesses")
      .update({ tool_overrides: overridesFor(businessType, shown) as NonNullable<Json> })
      .eq("id", businessId);
    setBusy(false);
    if (error) {
      toast.error("Could not save your menu. Please try again.");
      return;
    }
    toast.success("Menu updated");
    await qc.invalidateQueries({ queryKey: ["manage", businessId] });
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
            on here. Reviews, feedback, leads, customers and settings are always shown.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {tools.map((t) => (
            <li
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/60 px-3 py-2"
            >
              <label htmlFor={`tool-${t.id}`} className="text-sm">
                {t.label}
                {!t.suggested && (
                  <span className="block text-xs text-muted-foreground">
                    Not usually needed for this business type
                  </span>
                )}
              </label>
              <Switch
                id={`tool-${t.id}`}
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
