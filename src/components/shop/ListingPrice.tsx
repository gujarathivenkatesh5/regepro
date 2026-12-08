import { formatMoney } from "@/lib/crm-rules";
import { priceDisplay, type ShopListing } from "@/lib/digital-shop";

export function ListingPrice({ item, currency = "INR", className = "" }: { item: Pick<ShopListing, "price" | "sale_price" | "price_mode" | "unit" | "tax">; currency?: string; className?: string }) {
  const p = priceDisplay(item);
  if (p.amount === null) return <span className={`font-semibold ${className}`}>Price on request</span>;
  return (
    <span className={`font-semibold ${className}`}>
      {p.prefix}{formatMoney(p.amount, currency)}
      {p.was !== null && <s className="ml-1.5 text-xs font-normal text-muted-foreground">{formatMoney(p.was, currency)}</s>}
      <span className="text-xs font-normal text-muted-foreground"> /{item.unit}{Number(item.tax) > 0 ? ` + ${item.tax}% GST` : ""}</span>
    </span>
  );
}
