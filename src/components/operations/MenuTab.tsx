import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import QRCode from "qrcode";
import { Loader2, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deleteDiningTable } from "@/lib/ops-suite.functions";
import { normalizeServiceCategory } from "@/lib/review-rules";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { catalogueWord } from "@/lib/operations";
import { ShareLink, errMsg } from "./ShareLink";
import { useBusinessLocale } from "@/components/ops/common";
import { invitationOrigin } from "@/lib/public-origin";
import { MediaUploader } from "@/components/media/MediaUploader";

type Item = Database["public"]["Tables"]["catalog_items"]["Row"] & { image_url?: string };
const DIETS = [
  ["", "Not food / not shown"],
  ["veg", "Veg"],
  ["non_veg", "Non-veg"],
  ["egg", "Egg"],
  ["vegan", "Vegan"],
] as const;

/** Menu / catalogue items plus table QR codes for ordering. */
export function MenuTab({
  businessId,
  businessType,
}: {
  businessId: string;
  businessType: string;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const word = catalogueWord(businessType);
  const isFood = businessType === "food_beverage";
  const [edit, setEdit] = useState<Item | "new" | null>(null);
  const { data: items = [], error, isLoading, refetch } = useQuery({
    queryKey: ["ops", "menu", businessId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("catalog_items")
        .select("*")
        .eq("business_id", businessId)
        .order("position")
        .order("name");
      if (error) throw error;
      return data as Item[];
    },
  });
  const invalidateMenuAndPos = () => {
    void qc.invalidateQueries({ queryKey: ["ops", "menu", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
  };
  const toggle = useMutation({
    mutationFn: async (i: Item) => {
      const { error } = await supabase
        .from("catalog_items")
        .update({ is_available: !i.is_available })
        .eq("id", i.id)
        .eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: invalidateMenuAndPos,
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("catalog_items").delete().eq("id", id).eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Removed");
      invalidateMenuAndPos();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))];
  // Reuse the services typed in Business setup instead of entering them twice.
  const importSetup = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("business_services")
        .select("name, description, service_category")
        .eq("business_id", businessId)
        .order("position");
      if (error) throw error;
      const have = new Set(items.map((i) => i.name.trim().toLowerCase()));
      const rows = (data ?? [])
        .filter((s) => s.name.trim() && !have.has(s.name.trim().toLowerCase()))
        .map((s, i) => ({
          business_id: businessId,
          name: s.name.trim().slice(0, 120),
          description: (s.description ?? "").slice(0, 400),
          diet: (() => {
            const cat = normalizeServiceCategory(s.service_category);
            return cat === "Veg" ? "veg" : cat === "Non-Veg" ? "non_veg" : "";
          })(),
          price: 0,
          is_available: false,
          position: items.length + i,
        }));
      if (rows.length) {
        const r = await supabase.from("catalog_items").insert(rows);
        if (r.error) throw r.error;
      }
      return rows.length;
    },
    onSuccess: (n) => {
      toast.success(
        n
          ? `Added ${n} — set prices, then switch them on`
          : "Everything from Business setup is already here",
      );
      invalidateMenuAndPos();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">{word.title}</h2>
        <p className="text-muted-foreground">
          {isFood
            ? "Customers see this list, order online, and table QR codes send orders straight to the right table."
            : `Customers browse your ${word.title.toLowerCase()} and place pickup or delivery orders online.`}
        </p>
      </div>
      <ShareLink
        path={`/order/${businessId}`}
        label={`${word.title} & ordering page`}
        fileName={`menu-${businessId}`}
      />
      <div className="flex justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {items.length} {items.length === 1 ? word.one : word.many} ·{" "}
          {items.filter((i) => !i.is_available).length} sold out
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="glass"
            disabled={importSetup.isPending}
            onClick={() => importSetup.mutate()}
          >
            Copy from Business setup
          </Button>
          <Button variant="hero" onClick={() => setEdit("new")}>
            <Plus /> Add {word.one}
          </Button>
        </div>
      </div>
      {error ? (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
          <span>Could not load menu items.</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="glass rounded-2xl p-4 text-sm text-muted-foreground">
          Nothing added yet. Add your first {word.one}.
        </p>
      ) : (
        <div className="glass overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[640px] text-sm tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="p-3">Name</th>
                <th>Category</th>
                <th>Price</th>
                <th>Available</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-t border-border/50">
                  <td className="p-3">
                    <div className="flex items-center gap-2.5">
                      {i.image_url && (
                        <img
                          src={i.image_url}
                          alt=""
                          className="size-9 shrink-0 rounded-md border border-border object-cover"
                        />
                      )}
                      <div>
                        <div className="font-medium">
                          {i.name}{" "}
                          {i.diet && (
                            <Badge variant="secondary">
                              {DIETS.find((d) => d[0] === i.diet)?.[1]}
                            </Badge>
                          )}
                        </div>
                        {i.description && (
                          <p className="text-xs text-muted-foreground">{i.description}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>{i.category || "—"}</td>
                  <td>{bizLocale.format(Number(i.price))}</td>
                  <td>
                    <Switch
                      className="shrink-0"
                      checked={i.is_available}
                      onCheckedChange={() => toggle.mutate(i)}
                      aria-label={`${i.name} available`}
                    />
                  </td>
                  <td className="whitespace-nowrap pr-3 text-right">
                    <Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(i)}>
                      <Pencil />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Delete"
                      onClick={() => confirm(`Remove ${i.name}?`) && del.mutate(i.id)}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isFood && <TablesSection businessId={businessId} />}
      {edit && (
        <ItemDialog
          businessId={businessId}
          isFood={isFood}
          item={edit === "new" ? null : edit}
          categories={cats}
          position={items.length}
          onClose={() => setEdit(null)}
        />
      )}
    </div>
  );
}

function ItemDialog({
  businessId,
  isFood,
  item,
  categories,
  position,
  onClose,
}: {
  businessId: string;
  isFood: boolean;
  item: Item | null;
  categories: string[];
  position: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const [f, setF] = useState({
    name: item?.name ?? "",
    category: item?.category ?? "",
    description: item?.description ?? "",
    price: String(item?.price ?? ""),
    diet: item?.diet ?? "",
    image_url: item?.image_url ?? "",
    position: item?.position ?? position,
  });
  const save = useMutation({
    mutationFn: async () => {
      const row = {
        business_id: businessId,
        name: f.name.trim(),
        category: f.category.trim().slice(0, 60),
        description: f.description.trim().slice(0, 500),
        price: Math.max(0, Number(f.price) || 0),
        diet: isFood ? f.diet : "",
        image_url: f.image_url.trim().slice(0, 1000),
        position: Number(f.position) || 0,
      };
      const { error } = item
        ? await supabase
            .from("catalog_items")
            .update(row as never)
            .eq("id", item.id)
            .eq("business_id", businessId)
        : await supabase.from("catalog_items").insert(row as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["ops", "menu", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? "Edit" : "Add"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label htmlFor="mi-name">Name</Label>
            <Input
              id="mi-name"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              maxLength={120}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="mi-cat">Category</Label>
              <Input
                id="mi-cat"
                list="mi-cats"
                value={f.category}
                onChange={(e) => setF({ ...f, category: e.target.value })}
                placeholder={isFood ? "e.g. Starters" : "e.g. Featured"}
              />
              <datalist id="mi-cats">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <Label htmlFor="mi-price">Price ({bizLocale.symbol})</Label>
              <Input
                id="mi-price"
                type="number"
                min={0}
                step="0.01"
                value={f.price}
                onChange={(e) => setF({ ...f, price: e.target.value })}
              />
            </div>
          </div>
          {isFood && (
            <div>
              <Label>Food type</Label>
              <Select
                value={f.diet || "none"}
                onValueChange={(v) => setF({ ...f, diet: v === "none" ? "" : v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIETS.map(([k, l]) => (
                    <SelectItem key={k || "none"} value={k || "none"}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="mi-desc">Description</Label>
            <Textarea
              id="mi-desc"
              rows={2}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
              maxLength={500}
            />
          </div>
          <MediaUploader
            businessId={businessId}
            category="product"
            label={isFood ? "Dish photo" : "Item photo"}
            value={f.image_url || ""}
            onUploaded={(a) => setF({ ...f, image_url: a.url })}
            onClear={() => setF({ ...f, image_url: "" })}
          />
          <div>
            <Label htmlFor="mi-pos">Order in list</Label>
            <Input
              id="mi-pos"
              type="number"
              value={f.position}
              onChange={(e) => setF({ ...f, position: Number(e.target.value) })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="hero"
            disabled={!f.name.trim() || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TablesSection({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const deleteTableFn = useServerFn(deleteDiningTable);
  const [label, setLabel] = useState("");
  const { data: tables = [] } = useQuery({
    queryKey: ["ops", "tables", businessId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("dining_tables")
        .select("*")
        .eq("business_id", businessId)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const add = useMutation({
    mutationFn: async () => {
      const labels = label
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 50);
      const { error } = await supabase
        .from("dining_tables")
        .insert(labels.map((l) => ({ business_id: businessId, label: l.slice(0, 40) })));
      if (error)
        throw new Error(
          error.code === "23505" ? "A table with that name already exists" : error.message,
        );
    },
    onSuccess: () => {
      setLabel("");
      void qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const update = useMutation({
    mutationFn: async (p: { id: string; is_active?: boolean; remove?: boolean }) => {
      if (p.remove) {
        await deleteTableFn({ data: { businessId, tableId: p.id } });
        return;
      }
      const { error } = await supabase
        .from("dining_tables")
        .update({ is_active: !!p.is_active })
        .eq("id", p.id)
        .eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const link = (token: string) => `${invitationOrigin()}/order/${businessId}?table=${token}`;
  async function printAll() {
    const active = tables.filter((t) => t.is_active);
    const svgs = await Promise.all(
      active.map((t) =>
        QRCode.toString(link(t.token), { type: "svg", margin: 2, errorCorrectionLevel: "M" }),
      ),
    );
    const w = window.open("", "_blank");
    if (!w) {
      toast.error("Allow pop-ups to print");
      return;
    }
    w.document.write(
      `<!doctype html><html><head><title>Table QR codes</title><style>@page{size:A4;margin:10mm}body{font-family:system-ui}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}.c{border:0.2mm dashed #999;padding:4mm;text-align:center;break-inside:avoid}.c svg{width:50mm;height:50mm}h2{margin:2mm 0 0;font-size:14pt}p{margin:0;font-size:9pt}</style></head><body><div class="g">${active.map((t, i) => `<div class="c">${svgs[i]}<h2>Table ${t.label.replace(/[<>&]/g, "")}</h2><p>Scan to see the menu &amp; order</p></div>`).join("")}</div><script>setTimeout(()=>print(),300)</script></body></html>`,
    );
    w.document.close();
  }
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">Tables &amp; table QR codes</h3>
      <p className="text-sm text-muted-foreground">
        Each table gets its own QR code. Orders placed from it show the table number in your orders
        screen.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-sm"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Table names, e.g. 1, 2, 3, Patio 1"
        />
        <Button
          variant="glass"
          disabled={!label.trim() || add.isPending}
          onClick={() => add.mutate()}
        >
          <Plus /> Add tables
        </Button>
        <Button variant="glass" disabled={!tables.some((t) => t.is_active)} onClick={printAll}>
          <Printer /> Print table QR codes
        </Button>
      </div>
      {tables.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((t) => (
            <li
              key={t.id}
              className="glass flex items-center justify-between gap-2 rounded-xl p-2 text-sm"
            >
              <span className="font-medium">Table {t.label}</span>
              <span className="flex items-center gap-1">
                <Switch
                  className="shrink-0"
                  checked={t.is_active}
                  onCheckedChange={(v) => update.mutate({ id: t.id, is_active: v })}
                  aria-label={`Table ${t.label} active`}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Copy table link"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(link(t.token))
                      .then(() => toast.success("Link copied"), () => toast.error("Could not copy link"));
                  }}
                >
                  Link
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Delete table"
                  onClick={() =>
                    confirm(`Delete table ${t.label}? Its printed QR will stop working.`) &&
                    update.mutate({ id: t.id, remove: true })
                  }
                >
                  <Trash2 />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
