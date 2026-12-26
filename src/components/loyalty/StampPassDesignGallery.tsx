import { Check } from "lucide-react";
import { StampCardFace } from "@/components/loyalty/StampCardFace";
import {
  STAMPPASS_STARTER_DESIGNS,
  type StarterDesign,
} from "@/lib/stamppass-themes";

/**
 * StampPass 1.4.2 ready-made designs gallery (10 original StarterDesigns.php themes + 5 bonus palettes).
 * Clicking any card applies its colors, stamp style, pattern, icon, and shape in one tap.
 */
export function StampPassDesignGallery({
  selectedColor,
  businessName,
  onSelect,
}: {
  selectedColor?: string | null;
  businessName?: string;
  onSelect: (design: StarterDesign) => void;
}) {
  const norm = (selectedColor ?? "").toLowerCase();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {STAMPPASS_STARTER_DESIGNS.map((d) => {
        const active =
          norm !== "" &&
          (d.palette.background_color.toLowerCase() === norm ||
            d.palette.stamp_color.toLowerCase() === norm);
        return (
          <button
            key={d.id}
            type="button"
            onClick={() => onSelect(d)}
            className={`group relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border p-2.5 text-left transition-all ${
              active
                ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                : "border-border bg-card hover:border-primary/45 hover:shadow-md"
            }`}
          >
            <StampCardFace
              title={businessName?.trim() || d.name}
              subtitle={d.category}
              stamps={Math.min(3, d.stampsRequired)}
              required={Math.min(8, d.stampsRequired)}
              color={d.palette.background_color}
              palette={d.palette}
              stampStyle={d.stampStyle}
              bgPattern={d.pattern}
              icon={d.icon}
              shape={d.shape}
              showWatermark={false}
              compact
              tilt={false}
            />
            <div className="flex min-w-0 items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{d.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {d.category} · {d.stampsRequired} stamps
                </p>
              </div>
              {active && (
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-3" aria-hidden />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
