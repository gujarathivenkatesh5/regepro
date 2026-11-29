import { Sparkles } from "lucide-react";
import type { BulkBrand } from "@/lib/bulk-qr/rules";

export function BulkIdentity({ brand }: { brand: BulkBrand }) {
  return <div className="flex items-center gap-3 font-semibold"><span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">{brand.logo ? <img src={brand.logo} alt={brand.name} className="size-10 object-contain" /> : <Sparkles className="size-6" />}</span><span>{brand.name}</span></div>;
}
