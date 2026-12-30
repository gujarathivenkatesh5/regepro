// Generic, permission-aware list + form for one business table. Data access is decided by the database rules;
// `canWrite` only hides buttons people could not use anyway.
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { db, errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { formatMoney } from "@/lib/crm-rules";
import { readAllPages } from "@/lib/complete-read";
import { MediaUploader } from "@/components/media/MediaUploader";

export type Opt = { value: string; label: string; retired?: boolean };
export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "money"
  | "date"
  | "datetime"
  | "select"
  | "bool"
  | "ref"
  | "tags"
  | "email"
  | "phone"
  | "url"
  | "image"
  | "images";
export type RefSpec = { table: string; label: string; businessScoped?: boolean };
export type Field = {
  key: string;
  label: string;
  type?: FieldType;
  options?: Opt[];
  ref?: RefSpec;
  required?: boolean;
  placeholder?: string;
  help?: string;
  list?: boolean;
  form?: boolean;
  readOnly?: boolean;
  default?: unknown;
  max?: number;
  full?: boolean;
  render?: (row: Row, refs: RefMaps) => ReactNode;
};
export type Row = Record<string, unknown> & { id: string };
export type RefMaps = Record<string, Map<string, string>>;
export type StatItem = { label: string; value: ReactNode; hint?: string };
type CustomField = {
  key: string;
  label: string;
  field_type: string;
  options: string[];
  required: boolean;
};

const NONE = "__none__";

export function useRefOptions(businessId: string, specs: RefSpec[]) {
  const key = specs
    .map((s) => `${s.table}.${s.label}`)
    .sort()
    .join("|");
  return useQuery({
    queryKey: ["refs", businessId, key],
    enabled: specs.length > 0,
    queryFn: async () => {
      const out: Record<string, Opt[]> = {};
      await Promise.all(
        [...new Map(specs.map((s) => [`${s.table}.${s.label}`, s])).values()].map(async (s) => {
          const data = await readAllPages<Row>((from, to) => {
            // Retired rows are still loaded so saved records keep showing their names; pickers hide them.
            const lifecycle = [
              "branches",
              "staff_members",
              "business_groups",
              "businesses",
              "landing_pages",
              "review_qr_codes",
              "feedback",
            ].includes(s.table);
            let q = db
              .from(s.table)
              .select(lifecycle ? `id, ${s.label}, deleted_at, archived_at` : `id, ${s.label}`)
              .order(s.label)
              .order("id");
            if (s.businessScoped !== false) q = q.eq("business_id", businessId);
            return q.range(from, to);
          });
          out[`${s.table}.${s.label}`] = data.map((r) => ({
            value: r.id,
            label: String(r[s.label] ?? ""),
            ...(r["deleted_at"] || r["archived_at"] ? { retired: true } : {}),
          }));
        }),
      );
      return out;
    },
  });
}

export function cellText(f: Field, row: Row, refs: RefMaps, currency = "INR"): ReactNode {
  if (f.render) return f.render(row, refs);
  const v = row[f.key];
  if (v === null || v === undefined || v === "")
    return <span className="text-muted-foreground">—</span>;
  switch (f.type) {
    case "money":
      return formatMoney(Number(v), currency);
    case "bool":
      return v ? "Yes" : "No";
    case "date":
      return String(v);
    case "datetime":
      return new Date(String(v)).toLocaleString();
    case "select":
      return (
        <Badge variant="secondary">
          {f.options?.find((o) => o.value === v)?.label ?? String(v)}
        </Badge>
      );
    case "ref":
      return refs[f.key]?.get(String(v)) ?? "—";
    case "tags":
      return Array.isArray(v) ? v.join(", ") : String(v);
    case "image":
      return (
        <img
          src={String(v)}
          alt=""
          className="size-9 rounded-md border border-border object-cover"
        />
      );
    case "images":
      return Array.isArray(v) && v.length ? (
        <span className="text-xs text-muted-foreground">{v.length} image(s)</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    default:
      return String(v);
  }
}

function toInput(f: Field, v: unknown): string | string[] {
  if (f.type === "images") return Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
  if (v === null || v === undefined) return f.type === "ref" || f.type === "select" ? NONE : "";
  if (f.type === "datetime") {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime())
      ? ""
      : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  if (f.type === "tags") return Array.isArray(v) ? v.join(", ") : String(v);
  return String(v);
}

function fromInput(f: Field, s: string | boolean | string[]): unknown {
  if (f.type === "bool") return !!s;
  if (f.type === "images")
    return Array.isArray(s)
      ? s.map((x) => x.trim()).filter(Boolean)
      : String(s)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
  const str = String(s);
  if (f.type === "ref" || f.type === "select") return str === NONE ? null : str;
  if (f.type === "number" || f.type === "money")
    return str.trim() === "" ? (f.required ? 0 : null) : Number(str);
  if (f.type === "date") return str || null;
  if (f.type === "datetime") return str ? new Date(str).toISOString() : null;
  if (f.type === "tags")
    return str
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  return str.trim();
}

export function RecordForm({
  fields,
  values,
  onChange,
  refOptions,
  idPrefix,
  businessId,
  custom,
  customValues,
  onCustomChange,
}: {
  fields: Field[];
  values: Record<string, string | boolean | string[]>;
  onChange: (k: string, v: string | boolean | string[]) => void;
  refOptions: Record<string, Opt[]>;
  idPrefix: string;
  businessId?: string;
  custom?: CustomField[];
  customValues?: Record<string, string | boolean>;
  onCustomChange?: (k: string, v: string | boolean) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields
        .filter((f) => f.form !== false)
        .map((f) => {
          const id = `${idPrefix}-${f.key}`;
          const v = values[f.key];
          const wide = f.full || f.type === "textarea";
          if (f.type === "bool") {
            return (
              <label
                key={f.key}
                htmlFor={id}
                className={`flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 ${wide ? "sm:col-span-2" : ""}`}
              >
                <span className="text-sm">
                  {f.label}
                  {f.help && <span className="block text-xs text-muted-foreground">{f.help}</span>}
                </span>
                <Switch
                  id={id}
                  checked={!!v}
                  disabled={f.readOnly}
                  onCheckedChange={(c) => onChange(f.key, c)}
                />
              </label>
            );
          }
          if (f.type === "select" || f.type === "ref") {
            const opts =
              f.type === "ref" && f.ref
                ? (refOptions[`${f.ref.table}.${f.ref.label}`] ?? [])
                    .filter((o) => !o.retired || o.value === String(v ?? ""))
                    .map(({ value, label }) => ({ value, label }))
                : (f.options ?? []);
            return (
              <div key={f.key} className={wide ? "sm:col-span-2" : ""}>
                <SimpleSelect
                  id={id}
                  label={`${f.label}${f.required ? " *" : ""}`}
                  value={String(v ?? NONE)}
                  onChange={(x) => onChange(f.key, x)}
                  options={[
                    ...(f.required && f.type === "select" ? [] : [{ value: NONE, label: "—" }]),
                    ...opts,
                  ]}
                />
                {f.help && <p className="mt-1 text-xs text-muted-foreground">{f.help}</p>}
              </div>
            );
          }
          if (f.type === "image") {
            const strVal = String(v ?? "");
            return (
              <div key={f.key} className={`grid gap-2 ${wide ? "sm:col-span-2" : ""}`}>
                <Label htmlFor={id}>
                  {f.label}
                  {f.required ? " *" : ""}
                </Label>
                <MediaUploader
                  businessId={businessId ?? null}
                  category="product"
                  label={f.label}
                  value={strVal}
                  disabled={!!f.readOnly}
                  onUploaded={(a) => onChange(f.key, a.url)}
                  onClear={() => onChange(f.key, "")}
                />
                <Input
                  id={id}
                  maxLength={f.max ?? 1000}
                  placeholder={f.placeholder ?? "Or paste an https:// image link"}
                  readOnly={f.readOnly}
                  value={strVal}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
                {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
              </div>
            );
          }
          if (f.type === "images") {
            const list = Array.isArray(v) ? v : [];
            const maxItems = f.max ?? 8;
            return (
              <div key={f.key} className="grid gap-2 sm:col-span-2">
                <Label>
                  {f.label} ({list.length}/{maxItems})
                </Label>
                {list.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {list.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="relative size-16 overflow-hidden rounded-lg border border-border bg-card"
                      >
                        <img src={url} alt="" className="h-full w-full object-cover" />
                        {!f.readOnly && (
                          <button
                            type="button"
                            aria-label="Remove image"
                            onClick={() =>
                              onChange(
                                f.key,
                                list.filter((_, j) => j !== idx),
                              )
                            }
                            className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-background/85 text-foreground shadow"
                          >
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {!f.readOnly && list.length < maxItems && (
                  <MediaUploader
                    businessId={businessId ?? null}
                    category="gallery"
                    label="Add gallery image"
                    value=""
                    onUploaded={(a) =>
                      onChange(
                        f.key,
                        [...list.filter((u) => u !== a.url), a.url].slice(0, maxItems),
                      )
                    }
                  />
                )}
                {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
              </div>
            );
          }
          return (
            <div key={f.key} className={`grid gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
              <Label htmlFor={id}>
                {f.label}
                {f.required ? " *" : ""}
              </Label>
              {f.type === "textarea" ? (
                <Textarea
                  id={id}
                  rows={4}
                  maxLength={f.max ?? 4000}
                  placeholder={f.placeholder}
                  value={String(v ?? "")}
                  readOnly={f.readOnly}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
              ) : (
                <Input
                  id={id}
                  maxLength={f.max ?? 300}
                  placeholder={f.placeholder}
                  readOnly={f.readOnly}
                  required={f.required}
                  type={
                    f.type === "date"
                      ? "date"
                      : f.type === "datetime"
                        ? "datetime-local"
                        : f.type === "email"
                          ? "email"
                          : f.type === "url"
                            ? "url"
                            : "text"
                  }
                  inputMode={
                    f.type === "number" || f.type === "money"
                      ? "decimal"
                      : f.type === "phone"
                        ? "tel"
                        : undefined
                  }
                  value={String(v ?? "")}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
              )}
              {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
            </div>
          );
        })}
      {custom?.map((c) => {
        const id = `${idPrefix}-custom-${c.key}`;
        const v = customValues?.[c.key];
        if (c.field_type === "checkbox") {
          return (
            <label
              key={c.key}
              htmlFor={id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2"
            >
              <span className="text-sm">{c.label}</span>
              <Switch id={id} checked={!!v} onCheckedChange={(x) => onCustomChange?.(c.key, x)} />
            </label>
          );
        }
        if (c.field_type === "select") {
          return (
            <SimpleSelect
              key={c.key}
              id={id}
              label={c.label}
              value={String(v || NONE)}
              onChange={(x) => onCustomChange?.(c.key, x === NONE ? "" : x)}
              options={[
                { value: NONE, label: "—" },
                ...c.options.map((o) => ({ value: o, label: o })),
              ]}
            />
          );
        }
        return (
          <div key={c.key} className="grid gap-1.5">
            <Label htmlFor={id}>
              {c.label}
              {c.required ? " *" : ""}
            </Label>
            <Input
              id={id}
              type={c.field_type === "date" ? "date" : "text"}
              inputMode={c.field_type === "number" ? "decimal" : undefined}
              maxLength={300}
              value={String(v ?? "")}
              onChange={(e) => onCustomChange?.(c.key, e.target.value)}
            />
          </div>
        );
      })}
    </div>
  );
}

export type RecordTableProps = {
  businessId: string;
  table: string;
  title: string;
  description?: string | undefined;
  fields: Field[];
  canWrite: boolean;
  canDelete?: boolean | undefined;
  order?: { column: string; ascending?: boolean } | undefined;
  search?: string[] | undefined;
  filters?: { key: string; label: string; options: Opt[] }[] | undefined;
  rowActions?: ((row: Row, reload: () => void) => ReactNode) | undefined;
  stats?: ((rows: Row[]) => StatItem[]) | undefined;
  defaults?: Record<string, unknown> | undefined;
  emptyText?: string | undefined;
  transform?:
    | ((values: Record<string, unknown>, existing: Row | null) => Record<string, unknown> | string)
    | undefined;
  queryKey?: unknown[] | undefined;
  match?: Record<string, string | null> | undefined;
  customEntity?: string | undefined;
  currency?: string | undefined;
  addLabel?: string | undefined;
  headerActions?: ReactNode;
  onOpen?: ((row: Row) => void) | undefined;
  onCreated?: ((row: Row) => void | Promise<void>) | undefined;
  onChanged?: (() => void) | undefined;
  allowEdit?: ((row: Row) => boolean) | undefined;
  select?: string | undefined;
};

export function RecordTable(p: RecordTableProps) {
  const qc = useQueryClient();
  const key = p.queryKey ?? ["records", p.table, p.businessId, p.match ?? null];
  const refSpecs = p.fields.flatMap((f) => (f.type === "ref" && f.ref ? [f.ref] : []));
  const refs = useRefOptions(p.businessId, refSpecs);
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: key,
    queryFn: () =>
      readAllPages<Row>((from, to) => {
        let q = db
          .from(p.table)
          .select(p.select ?? "*")
          .eq("business_id", p.businessId);
        for (const [k, v] of Object.entries(p.match ?? {}))
          q = v === null ? q.is(k, null) : q.eq(k, v);
        return q
          .order(p.order?.column ?? "created_at", { ascending: p.order?.ascending ?? false })
          .order("id")
          .range(from, to);
      }),
  });
  const custom = useQuery({
    queryKey: ["custom_fields", p.businessId, p.customEntity],
    enabled: !!p.customEntity,
    queryFn: async () => {
      const { data, error } = await db
        .from("custom_fields")
        .select("key, label, field_type, options, required")
        .eq("business_id", p.businessId)
        .eq("entity", p.customEntity)
        .order("position");
      if (error) throw new Error(error.message);
      return (data ?? []) as CustomField[];
    },
  });
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [q, filter, p.businessId, p.table]);
  const [open, setOpen] = useState<Row | "new" | null>(null);
  const refMaps: RefMaps = useMemo(() => {
    const m: RefMaps = {};
    for (const f of p.fields)
      if (f.type === "ref" && f.ref)
        m[f.key] = new Map(
          (refs.data?.[`${f.ref.table}.${f.ref.label}`] ?? []).map((o) => [o.value, o.label]),
        );
    return m;
  }, [refs.data, p.fields]);
  const rows = useMemo(() => {
    const all = data ?? [];
    const term = q.trim().toLowerCase();
    return all.filter(
      (r) =>
        Object.entries(filter).every(([k, v]) => v === "all" || String(r[k] ?? "") === v) &&
        (!term ||
          (p.search ?? p.fields.filter((f) => !f.type || f.type === "text").map((f) => f.key)).some(
            (k) =>
              String(r[k] ?? "")
                .toLowerCase()
                .includes(term),
          )),
    );
  }, [data, q, filter, p.search, p.fields]);
  const listFields = p.fields.filter((f) => f.list);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["role-calendar", p.businessId] });
    p.onChanged?.();
  };

  if (error || refs.error || custom.error)
    return (
      <SectionCard title={p.title}>
        <p className="text-sm text-destructive">
          {errorMessage(error ?? refs.error ?? custom.error)}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void reload();
            void refs.refetch();
            if (p.customEntity) void custom.refetch();
          }}
        >
          Retry
        </Button>
      </SectionCard>
    );
  if (isLoading) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      {p.stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {p.stats(data ?? []).map((s) => (
            <Stat key={s.label} label={s.label} value={s.value} hint={s.hint} />
          ))}
        </div>
      )}
      <SectionCard
        title={p.title}
        description={p.description}
        actions={
          <>
            {p.headerActions}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isFetching}
              aria-label={`Refresh ${p.title}`}
              onClick={() => void reload()}
            >
              <RefreshCw className={isFetching ? "animate-spin" : undefined} /> Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="glass"
              disabled={!rows.length}
              onClick={() =>
                downloadCsv(
                  `${p.table}_${p.businessId}.csv`,
                  p.fields.map((f) => f.label),
                  rows.map((r) =>
                    p.fields.map((f) =>
                      f.type === "ref"
                        ? (refMaps[f.key]?.get(String(r[f.key])) ?? "")
                        : Array.isArray(r[f.key])
                          ? (r[f.key] as unknown[]).join("; ")
                          : (r[f.key] ?? ""),
                    ),
                  ),
                )
              }
            >
              CSV
            </Button>
            {p.canWrite && (
              <Button type="button" size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> {p.addLabel ?? "Add"}
              </Button>
            )}
          </>
        }
      >
        {((data?.length ?? 0) > 5 || p.filters?.length) && (
          <div className="mb-4 flex flex-wrap gap-2">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label={`Search ${p.title}`}
              />
            </div>
            {p.filters?.map((f) => (
              <SimpleSelect
                key={f.key}
                id={`flt-${p.table}-${f.key}`}
                className="w-44"
                value={filter[f.key] ?? "all"}
                onChange={(v) => setFilter({ ...filter, [f.key]: v })}
                options={[{ value: "all", label: `Any ${f.label.toLowerCase()}` }, ...f.options]}
              />
            ))}
          </div>
        )}
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {data?.length ? "Nothing matches." : (p.emptyText ?? "Nothing here yet.")}
            </p>
            {data?.length ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setQ("");
                  setFilter({});
                }}
              >
                Clear filters
              </Button>
            ) : p.canWrite ? (
              <Button type="button" size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> {p.addLabel ?? "Add"}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-secondary/40 text-left text-xs text-muted-foreground">
                <tr>
                  {listFields.map((f) => (
                    <th key={f.key} className="px-3 py-2 font-medium">
                      {f.label}
                    </th>
                  ))}
                  <th className="w-px" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * 50, page * 50 + 50).map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    {listFields.map((f, i) => (
                      <td key={f.key} className="px-3 py-2">
                        {i === 0 && p.onOpen ? (
                          <Button
                            type="button"
                            variant="link"
                            className="h-auto p-0 text-left font-medium"
                            onClick={() => p.onOpen?.(r)}
                          >
                            {cellText(f, r, refMaps, p.currency)}
                          </Button>
                        ) : (
                          cellText(f, r, refMaps, p.currency)
                        )}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {p.rowActions?.(r, reload)}
                      {p.canWrite && (p.allowEdit?.(r) ?? true) && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Edit"
                          onClick={() => setOpen(r)}
                        >
                          <Pencil />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 50 && (
          <div className="mt-3 flex items-center justify-end gap-3 text-sm">
            <Button
              type="button"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </Button>
            <span>
              Page {page + 1} of {Math.ceil(rows.length / 50)} · {rows.length} records
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={(page + 1) * 50 >= rows.length}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </SectionCard>
      {open && (
        <RecordDialog
          {...p}
          row={open === "new" ? null : open}
          refOptions={refs.data ?? {}}
          custom={custom.data ?? []}
          onClose={() => setOpen(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

function RecordDialog(
  p: RecordTableProps & {
    row: Row | null;
    refOptions: Record<string, Opt[]>;
    custom: CustomField[];
    onClose: () => void;
    onSaved: () => void;
  },
) {
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>(() => {
    const v: Record<string, string | boolean | string[]> = {};
    for (const f of p.fields) {
      const raw = p.row ? p.row[f.key] : (f.default ?? p.defaults?.[f.key]);
      v[f.key] = f.type === "bool" ? !!raw : toInput(f, raw);
    }
    return v;
  });
  const [cv, setCv] = useState<Record<string, string | boolean>>(
    () => (p.row?.["custom"] as Record<string, string | boolean>) ?? {},
  );
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const out: Record<string, unknown> = {};
    for (const f of p.fields) {
      if (f.form === false || f.readOnly) continue;
      const val = fromInput(f, values[f.key] ?? "");
      if (f.required && (val === null || val === "")) {
        toast.error(`${f.label} is required`);
        return;
      }
      if (
        (f.type === "number" || f.type === "money") &&
        val !== null &&
        Number.isNaN(val as number)
      ) {
        toast.error(`${f.label} must be a number`);
        return;
      }
      out[f.key] = val;
    }
    for (const c of p.custom)
      if (c.required && (cv[c.key] === undefined || cv[c.key] === "")) {
        toast.error(`${c.label} is required`);
        return;
      }
    if (p.customEntity) out["custom"] = cv;
    const final = p.transform ? p.transform(out, p.row) : out;
    if (typeof final === "string") {
      toast.error(final);
      return;
    }
    setBusy(true);
    const createdInsert = db
      .from(p.table)
      .insert({ ...p.defaults, ...final, business_id: p.businessId, ...(p.match ?? {}) });
    const res = p.row
      ? await db.from(p.table).update(final).eq("id", p.row.id).eq("business_id", p.businessId)
      : p.onCreated
        ? await createdInsert.select("*").single()
        : await createdInsert;
    setBusy(false);
    if (res.error) {
      toast.error(errorMessage(res.error));
      return;
    }
    toast.success(p.row ? "Saved" : "Added");
    if (!p.row && p.onCreated && res.data && typeof res.data === "object") {
      void Promise.resolve(p.onCreated(res.data as Row)).catch(() => undefined);
    }
    emitLiveSync({ businessId: p.businessId, domains: ["ops", "calendar"] });
    p.onSaved();
    p.onClose();
  }
  async function remove() {
    if (!p.row || busy || !confirm("Delete this record?")) return;
    setBusy(true);
    const { error } = await db.from(p.table).delete().eq("id", p.row.id).eq("business_id", p.businessId);
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Deleted");
      emitLiveSync({ businessId: p.businessId, domains: ["ops", "calendar"] });
      p.onSaved();
      p.onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && p.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {p.row ? `Edit — ${p.title}` : `${p.addLabel ?? "Add"} — ${p.title}`}
          </DialogTitle>
          <DialogDescription>{p.description ?? "Fields marked * are required."}</DialogDescription>
        </DialogHeader>
        <form id={`rf-${p.table}`} onSubmit={save}>
          <RecordForm
            fields={p.fields}
            values={values}
            onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
            refOptions={p.refOptions}
            idPrefix={`rf-${p.table}`}
            businessId={p.businessId}
            custom={p.custom}
            customValues={cv}
            onCustomChange={(k, v) => setCv((s) => ({ ...s, [k]: v }))}
          />
        </form>
        <DialogFooter className="gap-2">
          {p.row && (p.canDelete ?? p.canWrite) && (
            <Button type="button" variant="ghost" className="mr-auto text-destructive" disabled={busy} onClick={remove}>
              <Trash2 /> Delete
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={p.onClose}>
            Cancel
          </Button>
          <Button type="submit" form={`rf-${p.table}`} variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const opts = (pairs: [string, string][]): Opt[] =>
  pairs.map(([value, label]) => ({ value, label }));
