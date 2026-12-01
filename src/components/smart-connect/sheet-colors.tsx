import { FixedTextColors } from "@/components/print-cards/TextColors";
import { createSessionStore } from "@/lib/session-store";
import { SHEET_TEXTS, sheetTextColor, type SheetColors } from "./print";

/** One set of stock-sheet text colours shared by every Smart Connect print button in this tab. */
export const useSheetColors = createSessionStore<SheetColors>({});

export function SheetColorsPanel({ className = "" }: { className?: string }) {
  const [colors, setColors] = useSheetColors();
  return (
    <details className={`rounded-xl border border-border p-3 ${className}`} data-testid="sheet-colours">
      <summary className="cursor-pointer text-sm font-medium">Print sheet text colours</summary>
      <div className="mt-3">
        <FixedTextColors idPrefix="sheet" texts={SHEET_TEXTS} colors={colors} resolve={(k) => sheetTextColor(colors, k)} onChange={setColors}
          note="Colours for the caption and code printed under each QR. The QR codes stay black for reliable scanning." />
      </div>
    </details>
  );
}
