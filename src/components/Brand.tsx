import { Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/brand/LogoMark";
import type { DashboardHome } from "@/lib/dashboard-home";

/** `home` sends signed-in people to their dashboard; public pages leave it out and link to the website. */
export function Brand({ small = false, home }: { small?: boolean; home?: DashboardHome }) {
  const target = home ?? ({ to: "/" } as const);
  return (
    <Link {...target} aria-label={home ? "Go to your dashboard" : "ReviewGeniePro home"} className="inline-flex items-center gap-2 font-display font-semibold tracking-tight text-foreground">
      <LogoMark className={small ? "size-8" : "size-9"} />
      <span className={small ? "text-[18px] leading-6" : "text-lg"}>
        <span className="text-foreground">Review</span>
        <span className="text-brand-genie">Genie</span>
        <span className="text-brand-pro">Pro</span>
      </span>
    </Link>
  );
}
