/** Business sidebar menu: menu only, never access control (the database decides access). */
export type NavItem = { id: string; label: string };
export type NavGroup = { group: string; items: NavItem[] };
export const MORE_TOOLS_GROUP = "More tools (not in your menu)";
/** Loyalty sub-sections reachable directly from the menu; they open the Loyalty module at that section. */
export const LOYALTY_SHORTCUTS: NavItem[] = [
  { id: "loyalty#balance-cards", label: "↳ Points, prepaid, gift & membership cards" },
  { id: "loyalty#stamp-cards", label: "↳ Stamp cards" },
  { id: "loyalty#visit-packs", label: "↳ Visit packs" },
  { id: "loyalty#personal-vouchers", label: "↳ Personal vouchers" },
];
export const splitNavId = (id: string) => {
  const [tab, anchor] = id.split("#");
  return { tab: tab as string, anchor: anchor ?? null };
};

/**
 * Every section the person may open is listed: tools the business category or owner left out of the menu
 * go into a final "More tools" group instead of disappearing, so implemented features stay reachable.
 */
export function buildManageNav(
  groups: NavGroup[],
  opts: {
    allowed: (id: string) => boolean;
    inMenu: (id: string) => boolean;
    keepHidden?: (id: string) => boolean;
    skipLoyaltyShortcuts?: boolean;
    current: string;
  },
): NavGroup[] {
  const more: NavItem[] = [];
  const shown = groups
    .map((g) => {
      const items: NavItem[] = [];
      for (const i of g.items) {
        if (!opts.allowed(i.id)) continue;
        if (i.id !== opts.current && !opts.inMenu(i.id)) {
          if (!opts.keepHidden?.(i.id)) more.push(i);
          continue;
        }
        items.push(i);
        if (i.id === "loyalty" && !opts.skipLoyaltyShortcuts) {
          items.push(...LOYALTY_SHORTCUTS);
        }
      }
      return { group: g.group, items };
    })
    .filter((g) => g.items.length > 0);
  return more.length ? [...shown, { group: MORE_TOOLS_GROUP, items: more }] : shown;
}
