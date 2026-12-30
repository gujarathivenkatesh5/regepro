import type { ReactNode } from "react";
import { manageItemIcon, workTabIcon, type NavIconContext } from "@/lib/nav-icons";
import { cn } from "@/lib/utils";

export interface WorkspaceSubTabItem {
  id: string;
  label: string;
  badge?: string | number;
}

export function WorkspaceHubBar({
  title,
  description,
  items,
  activeId,
  onSelect,
  iconMode = "manage",
  iconCtx,
  rightSlot,
}: {
  title?: string;
  description?: string;
  items: readonly WorkspaceSubTabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  iconMode?: "manage" | "work";
  iconCtx?: NavIconContext | undefined;
  rightSlot?: ReactNode;
}) {
  if (items.length <= 1 && !title) return null;

  return (
    <div className="mb-5 min-w-0 max-w-full rounded-2xl border border-border bg-card/80 p-3 shadow-xs">
      {(title || rightSlot) && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-foreground">{title}</h2>}
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          {rightSlot}
        </div>
      )}
      {items.length > 1 && (
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label={title ? `${title} sections` : "Workspace sections"}
        >
          {items.map((item) => {
            const active = item.id === activeId;
            const ItemIcon =
              iconMode === "work" ? workTabIcon(item.id, iconCtx) : manageItemIcon(item.id, iconCtx);
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect(item.id)}
                className={cn(
                  "inline-flex min-h-9 max-w-full flex-wrap items-center gap-1.5 rounded-xl border px-3 py-1.5 text-left text-xs font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-background/70 text-foreground hover:bg-muted",
                )}
              >
                <ItemIcon className="size-3.5 shrink-0 opacity-85" aria-hidden />
                <span className="min-w-0 break-words">{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                      active
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
