import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import type { DashboardHome } from "@/lib/dashboard-home";

/** `home` sends signed-in people to their dashboard; public pages leave it out and link to the website. */
export function Brand({ small = false, home }: { small?: boolean; home?: DashboardHome }) {
  const target = home ?? ({ to: "/" } as const);
  return (
    <Link {...target} aria-label={home ? "Go to your dashboard" : "Business Growth OS home"} className="inline-flex items-center gap-2 font-display font-bold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-brand text-primary-foreground shadow-glow">
        <Sparkles className="size-4" />
      </span>
      <span className={small ? "text-base" : "text-lg"}>
        Business Growth <span className="text-gradient">OS</span>
      </span>
    </Link>
  );
}
