// One icon component for every product, service, sub-category and menu item. Order: Master Admin assignment →
// name rule (src/lib/item-icons.ts) → the business category's icon. Never an emoji.
import { memo } from "react";
import { resolveItemIcon } from "@/lib/item-icons";
import { useIconAssignments } from "@/hooks/use-icon-assignments";
import { glyphComponent } from "@/components/icons/item-glyphs";
import { categoryIcon } from "@/components/icons/CategoryIcon";

type Props = { name: string; categoryId?: string | null | undefined; keys?: string[]; className?: string; label?: string };

export const ItemIcon = memo(function ItemIcon({ name, categoryId, keys, className = "size-4", label }: Props) {
  const { data } = useIconAssignments();
  const r = resolveItemIcon(keys ? { name, keys } : { name }, data?.map ?? null);
  const a11y = label ? { role: "img" as const, "aria-label": label } : { "aria-hidden": true as const };
  if (r.customKey) {
    const svg = data?.custom.get(r.customKey);
    if (svg) return <span className={`inline-flex shrink-0 [&>svg]:size-full ${className}`} {...a11y} dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  const Glyph = glyphComponent(r.glyph);
  if (Glyph) return <Glyph className={`shrink-0 ${className}`} {...a11y} />;
  const Fallback = categoryIcon(categoryId);
  return <Fallback className={`shrink-0 ${className}`} {...a11y} />;
});
