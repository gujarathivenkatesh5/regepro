import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type QrSource, SOURCE_CATEGORIES } from "@/lib/print-card/sources";

export const CUSTOM_KEY = "custom:url";
/** Designs without a QR code (letterheads, packaging, price lists…). */
export const NONE_KEY = "none";

export function SourcePicker({ sources, value, onChange }: { sources: QrSource[]; value: string; onChange: (key: string) => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return SOURCE_CATEGORIES.map((c) => ({
      ...c,
      items: sources.filter((s) => s.category === c.key && (!t || `${s.label} ${s.url}`.toLowerCase().includes(t))),
    })).filter((g) => g.items.length);
  }, [sources, q]);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="card-source">QR code on this design</Label>
      <Input placeholder="Search QR codes…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search QR codes" />
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="card-source" aria-label="QR code on this design">
          <SelectValue placeholder="Choose an existing QR" />
        </SelectTrigger>
        <SelectContent className="max-h-80">
          {groups.map((g) => (
            <SelectGroup key={g.key}>
              <SelectLabel>{g.label}</SelectLabel>
              {g.items.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
          <SelectGroup>
            <SelectLabel>Other</SelectLabel>
            <SelectItem value={CUSTOM_KEY}>Custom URL (type a link)</SelectItem>
            <SelectItem value={NONE_KEY}>No QR code on this design</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
