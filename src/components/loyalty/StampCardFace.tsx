import type { ReactNode } from "react";
import { Check, Gift, Stamp } from "lucide-react";
import { CardFace, cardAccent } from "@/components/loyalty/CustomerCardParts";

/** Stamp card face shared by the join page and the customer's card: title, progress pill and one circle per stamp. */
export function StampCardFace({
  title,
  subtitle,
  pill,
  stamps,
  required,
  color,
  logoUrl,
  aside,
}: {
  title: string;
  subtitle: string;
  pill?: string;
  stamps: number;
  required: number;
  color?: string | null;
  logoUrl?: string | null;
  aside?: ReactNode;
}) {
  const accent = cardAccent(color);
  const total = Math.max(1, required);
  return (
    <CardFace
      label="Stamp card"
      title={title}
      subtitle={subtitle}
      color={color ?? null}
      {...(pill ? { pill } : {})}
      {...(logoUrl ? { logoUrl } : {})}
      aside={aside}
    >
      <ul
        className="grid grid-cols-5 gap-2.5"
        aria-label={`${Math.min(stamps, total)} of ${total} stamps collected`}
      >
        {Array.from({ length: total }, (_, i) => {
          const earned = i < stamps;
          const last = i === total - 1;
          const Icon = earned ? Check : last ? Gift : Stamp;
          return (
            <li
              key={i}
              aria-label={earned ? "Stamped" : last ? "Reward" : "Empty"}
              className={`grid aspect-square place-items-center rounded-full transition-all duration-150 ${earned ? "bg-primary text-primary-foreground shadow-sm" : `border border-border/80 bg-surface-alt ${last ? "text-warning" : "text-muted-foreground"}`}`}
              style={earned ? accent?.fill : undefined}
            >
              <Icon className="size-5" aria-hidden />
            </li>
          );
        })}
      </ul>
    </CardFace>
  );
}
