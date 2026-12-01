import { FixedTextColors } from "@/components/print-cards/TextColors";
import { BULK_PRINT_TEXTS, bulkTextColor, useBulkPrintColors } from "@/lib/bulk-qr/print-colors";

export function BulkPrintColorsPanel() {
  const [colors, setColors] = useBulkPrintColors();
  return (
    <details className="rounded-xl border border-border p-3" data-testid="bulk-print-colours">
      <summary className="cursor-pointer text-sm font-medium">Download text colours</summary>
      <div className="mt-3">
        <FixedTextColors idPrefix="bulk-print" texts={BULK_PRINT_TEXTS} colors={colors} resolve={(k) => bulkTextColor(colors, k)} onChange={setColors}
          note="Used for ZIP and PDF stock downloads. The QR code and white paper stay as they are." />
      </div>
    </details>
  );
}
