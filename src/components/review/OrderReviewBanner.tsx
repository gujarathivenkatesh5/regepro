import { useState } from "react";
import { Check, Plus, ShoppingBag, Sparkles, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeOrderLabel } from "@/lib/order-review";
import { chipBase, chipOff, chipOn } from "@/components/review/styles/shared";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";
import { cn } from "@/lib/utils";

/**
 * Editable summary card shown ONLY when a customer arrives from a post-order review link.
 * Pre-populates ordered dishes and owner/style keywords once, and lets the customer freely
 * remove any item/keyword or add new ones without ever forcing updates back.
 */
export function OrderReviewBanner({ s }: { s: ReviewWriterState }) {
  const [newDish, setNewDish] = useState("");
  const [newKw, setNewKw] = useState("");
  const order = s.props.orderContext;
  if (!order) return null;

  const activeDishNorms = new Set(s.orderedDishes.map(normalizeOrderLabel));
  const inactiveOrderDishes = s.availableOrderDishes.filter(
    (d) => !activeDishNorms.has(normalizeOrderLabel(d)),
  );
  const isFoodBusiness = (s.props.businessType ?? "").trim().toLowerCase() === "food_beverage";
  const modeLabel =
    order.mode === "delivery"
      ? "Delivery"
      : order.mode === "pickup" || order.mode === "takeaway"
        ? "Takeaway / Pickup"
        : order.mode === "invoice"
          ? "Invoice / Counter"
          : order.mode === "quotation"
            ? "Quotation / Proposal"
            : order.mode === "multi_day_project"
              ? "Multi-Day Schedule"
              : order.mode === "shoot"
                ? "Shoot / Event"
                : order.tableLabel
                  ? `Table ${order.tableLabel}`
                  : isFoodBusiness
                    ? "Dine-in"
                    : "In-store / Counter";

  function addDish() {
    if (s.addCustomOrderDish(newDish)) setNewDish("");
  }

  function addKeyword() {
    if (s.addCustomOrderKeyword(newKw)) setNewKw("");
  }

  return (
    <section
      aria-label={`Order ${order.orderNo} selections`}
      className="mt-4 grid min-w-0 gap-3 rounded-2xl border border-primary/30 bg-primary/[0.04] p-3.5 text-left sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
            <ShoppingBag className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight">
              {order.orderNo > 0 ? `Order #${order.orderNo}` : "Your order"} items &amp; keywords · {modeLabel}
            </h3>
            <p className="text-xs text-muted-foreground">
              Auto-selected from your order — remove any pill or add your own below before generating.
            </p>
          </div>
        </div>
        {(s.orderedDishes.length > 0 || s.orderKeywords.length > 0) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
            onClick={s.clearOrderSelections}
          >
            Clear order tags
          </Button>
        )}
      </div>

      {/* Ordered dishes (active = removable, inactive = add back) */}
      <div className="grid gap-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Dishes / items ({s.orderedDishes.length} selected)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.orderedDishes.map((dish) => (
            <button
              key={`ord-on-${dish}`}
              type="button"
              aria-pressed="true"
              onClick={() => s.toggleOrderedDish(dish)}
              className={cn(chipBase, chipOn, "min-h-8 px-2.5 text-xs")}
              title={`Remove ${dish}`}
            >
              <Check className="size-3 text-primary" aria-hidden />
              <span>{dish}</span>
              <X className="size-3 text-muted-foreground" aria-hidden />
            </button>
          ))}
          {inactiveOrderDishes.map((dish) => (
            <button
              key={`ord-off-${dish}`}
              type="button"
              aria-pressed="false"
              onClick={() => s.toggleOrderedDish(dish)}
              className={cn(chipBase, chipOff, "min-h-8 border-dashed px-2.5 text-xs")}
              title={`Add ${dish}`}
            >
              <Plus className="size-3 text-primary" aria-hidden />
              <span>{dish}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Input
            type="text"
            aria-label="Add another item"
            placeholder="Add dish or item…"
            value={newDish}
            maxLength={80}
            onChange={(e) => setNewDish(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addDish();
              }
            }}
            className="h-8 min-w-[140px] flex-1 bg-background/80 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!newDish.trim()}
            onClick={addDish}
            className="min-h-8 text-xs"
          >
            <Plus className="size-3" aria-hidden /> Add item
          </Button>
        </div>
      </div>

      {/* Additional keywords based on owner custom design behavior */}
      <div className="grid gap-1.5 border-t border-border/60 pt-2.5">
        <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Sparkles className="size-3 text-primary" aria-hidden />
          Additional keywords ({s.orderKeywords.length} active)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.orderKeywords.map((kw) => (
            <button
              key={`kw-on-${kw}`}
              type="button"
              aria-pressed="true"
              onClick={() => s.toggleOrderKeyword(kw)}
              className={cn(chipBase, chipOn, "min-h-8 px-2.5 text-xs")}
              title={`Remove keyword ${kw}`}
            >
              <Tag className="size-3 text-primary" aria-hidden />
              <span>{kw}</span>
              <X className="size-3 text-muted-foreground" aria-hidden />
            </button>
          ))}
          {s.orderSuggestedKeywords.map((kw) => (
            <button
              key={`kw-off-${kw}`}
              type="button"
              aria-pressed="false"
              onClick={() => s.toggleOrderKeyword(kw)}
              className={cn(chipBase, chipOff, "min-h-8 border-dashed px-2.5 text-xs")}
              title={`Add keyword ${kw}`}
            >
              <Plus className="size-3 text-primary" aria-hidden />
              <span>{kw}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Input
            type="text"
            aria-label="Add additional keyword"
            placeholder="Add keyword (e.g. Spicy, Crispy, Hot)…"
            value={newKw}
            maxLength={48}
            onChange={(e) => setNewKw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addKeyword();
              }
            }}
            className="h-8 min-w-[160px] flex-1 bg-background/80 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!newKw.trim()}
            onClick={addKeyword}
            className="min-h-8 text-xs"
          >
            <Plus className="size-3" aria-hidden /> Add keyword
          </Button>
        </div>
      </div>
    </section>
  );
}
