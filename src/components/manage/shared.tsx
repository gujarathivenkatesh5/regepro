import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function csvCell(v: unknown) {
  let s = String(v ?? "");
  // Neutralise spreadsheet formulas from visitor-entered text (=, +, -, @, tab, CR).
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  icon?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 max-w-full flex-col justify-between overflow-hidden rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-4 transition-colors hover:border-primary/50 sm:p-5">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <p className="min-w-0 break-words text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        {icon && (
          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary">
            {icon}
          </div>
        )}
      </div>
      <p className="mt-2 font-display text-2xl font-normal tracking-tight tabular-nums text-foreground sm:text-3xl">
        {value}
      </p>
      {hint && (
        <p className="mt-2 inline-flex w-fit max-w-full break-words rounded-pill border border-border/70 bg-surface-alt px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
          {hint}
        </p>
      )}
    </div>
  );
}

export function SimpleSelect({
  id,
  label,
  value,
  onChange,
  options,
  className,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  return (
    <div className={`grid min-w-0 content-start gap-1.5 ${className ?? ""}`}>
      {label && <Label htmlFor={id}>{label}</Label>}
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 max-w-full overflow-x-clip rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-display text-lg font-normal tracking-tight text-foreground">
            <span className="h-4 w-1 shrink-0 rounded-pill bg-primary" aria-hidden />
            <span>{title}</span>
          </h3>
          {description && (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
