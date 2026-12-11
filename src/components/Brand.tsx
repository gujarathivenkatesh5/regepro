import { Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/brand/LogoMark";
import type { DashboardHome } from "@/lib/dashboard-home";

/** `home` sends signed-in people to their dashboard; public pages leave it out and link to the website. */
export function Brand({ small = false, home }: { small?: boolean; home?: DashboardHome }) {
  const target = home ?? ({ to: "/" } as const);
  return (
    <Link {...target} aria-label={home ? "Go to your dashboard" : "ReviewGeniePro home"} className="inline-flex items-center gap-2 font-display font-bold tracking-tight">
      <LogoMark className={small ? "size-7" : "size-8"} />
      <span className={small ? "text-base" : "text-lg"}>
        ReviewGenie<span className="bg-linear-to-r from-[#26D9E8] to-[#5574FF] bg-clip-text text-transparent">Pro</span>
      </span>
    </Link>
  );
}
