import { ICON_QUERY } from "@/lib/brand";
import { cn } from "@/lib/utils";

export type LogoMarkVariant = "theme" | "brand" | "mono";

/**
 * Official ReviewGeniePro genie-lamp & 5-star review mark.
 * - `theme` (default): transparent artwork swapped automatically between Light and Dark themes
 *   (dark variant fills the speech bubble interior and lifts deep lamp shadows with no outer box).
 * - `brand`: universal rounded white badge icon for brand-locked surfaces on any background.
 * - `mono`: single-colour silhouette adapting to Light/Dark surfaces for print, stamps, or tinted headers.
 */
export function LogoMark({
  className = "size-8",
  title,
  variant = "theme",
}: {
  className?: string;
  title?: string;
  variant?: LogoMarkVariant;
}) {
  const a11y = title
    ? ({ role: "img", "aria-label": title } as const)
    : ({ "aria-hidden": true } as const);

  if (variant === "brand") {
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center", className)} {...a11y}>
        <img
          src={`/android-chrome-192x192.png${ICON_QUERY}`}
          alt=""
          aria-hidden="true"
          className="size-full rounded-[22%] object-contain"
          decoding="async"
        />
      </span>
    );
  }

  if (variant === "mono") {
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center", className)} {...a11y}>
        <img
          src={`/reviewgeniepro-mark.png${ICON_QUERY}`}
          alt=""
          aria-hidden="true"
          className="size-full object-contain opacity-90 brightness-0 grayscale dark:invert"
          decoding="async"
        />
      </span>
    );
  }

  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", className)} {...a11y}>
      <img
        src={`/reviewgeniepro-mark.png${ICON_QUERY}`}
        alt=""
        aria-hidden="true"
        className="size-full object-contain dark:hidden"
        decoding="async"
      />
      <img
        src={`/reviewgeniepro-mark-dark.png${ICON_QUERY}`}
        alt=""
        aria-hidden="true"
        className="hidden size-full object-contain dark:block"
        decoding="async"
      />
    </span>
  );
}
