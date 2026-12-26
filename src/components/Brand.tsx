import { Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/brand/LogoMark";
import type { DashboardHome } from "@/lib/dashboard-home";

/** `home` sends signed-in people to their dashboard; public pages leave it out and link to the website. */
export function Brand({ small = false, home }: { small?: boolean; home?: DashboardHome }) {
  const target = home ?? ({ to: "/" } as const);
  return (
    <Link {...target} aria-label={home ? "Go to your dashboard" : "ReviewGeniePro home"} className="inline-flex items-center gap-2.5 font-display font-normal tracking-tight text-foreground">
      <LogoMark className={small ? "size-7" : "size-8"} />
      <span className={small ? "text-[18px] leading-6" : "text-lg"}>
        ReviewGeniePro
      </span>
    </Link>
  );
}
