// Shared "type the exact ID to confirm" box for permanent deletes. Always a plain text field
// (letters, digits, hyphens, underscores, paste) so phones show the full keyboard, never a number pad.
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmIdMatches } from "@/lib/deletion-rules";

export function ConfirmIdInput({ id, expected, value, onChange, label, alternatives = [] }: {
  id: string; expected: string; value: string; onChange: (v: string) => void; label?: string; alternatives?: readonly string[];
}) {
  const mismatch = value.trim().length > 0 && !confirmIdMatches(value, expected, alternatives);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label ?? "To confirm, enter the following ID:"} <span className="select-all break-all font-mono font-semibold">{expected}</span></Label>
      <Input id={id} type="text" inputMode="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        placeholder="Enter exact confirmation ID" value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={mismatch} aria-describedby={mismatch ? `${id}-err` : undefined} className="font-mono" />
      {mismatch && <p id={`${id}-err`} className="text-xs text-destructive">This doesn't match. Enter it exactly as shown, including capital letters and hyphens.</p>}
    </div>
  );
}
