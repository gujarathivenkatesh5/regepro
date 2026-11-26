import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

export function Brand({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className="inline-flex items-center gap-2 font-display font-bold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-brand text-primary-foreground shadow-glow">
        <Sparkles className="size-4" />
      </span>
      <span className={small ? "text-base" : "text-lg"}>
        Business Growth <span className="text-gradient">OS</span>
      </span>
    </Link>
  );
}
