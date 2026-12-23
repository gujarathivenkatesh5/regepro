import { useState } from "react";
import { Info } from "lucide-react";

/**
 * Unobtrusive map data credit control that replaces the bulky default Leaflet attribution bar
 * (which is hidden centrally in src/styles.css) while preserving OpenStreetMap ODbL compliance.
 */
export function MapAttributionInfo() {
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-auto absolute bottom-2 right-2 z-[500] flex flex-col items-end gap-1">
      {open && (
        <div
          role="dialog"
          aria-label="Map data attribution"
          className="rounded-md border border-border/80 bg-popover/95 px-2 py-1 text-[11px] leading-snug text-popover-foreground shadow-sm backdrop-blur-sm"
        >
          Map data{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-primary"
          >
            &copy; OpenStreetMap contributors
          </a>
        </div>
      )}
      <button
        type="button"
        aria-label="Map data attribution"
        aria-expanded={open}
        title="Map data © OpenStreetMap contributors"
        onClick={() => setOpen((v) => !v)}
        className="grid size-6 place-items-center rounded-full border border-border/70 bg-background/80 text-muted-foreground shadow-xs backdrop-blur-sm transition-colors hover:bg-background hover:text-foreground"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
