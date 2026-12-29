import { Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/brand/LogoMark";
import type { DashboardHome } from "@/lib/dashboard-home";

/** `home` sends signed-in people to their dashboard; public pages leave it out and link to the website. */
export function Brand({ small = false, home }: { small?: boolean; home?: DashboardHome }) {
  const target = home ?? ({ to: "/" } as const);
  return (
    <Link {...target} aria-label={home ? "Go to your dashboard" : "ReviewGeniePro home"} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-sans font-bold tracking-tight text-foreground sm:gap-2">
      <LogoMark className={small ? "size-7 shrink-0 sm:size-8" : "size-9 shrink-0"} />
      <span className={small ? "text-base leading-6 sm:text-[18px]" : "text-lg"}>
        <span>Review</span>
        <span className="text-brand-genie">Genie</span>
        <span className="text-brand-pro">Pro</span>
      </span>
    </Link>
  );
}
