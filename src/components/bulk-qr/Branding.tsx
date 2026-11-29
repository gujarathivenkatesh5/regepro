import { Sparkles, Phone } from "lucide-react";
import type { BulkBrand } from "@/lib/bulk-qr/rules";

export function BulkIdentity({ brand }: { brand: BulkBrand }) {
  return <div className="flex items-center gap-3 font-semibold"><span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">{brand.logo ? <img src={brand.logo} alt={brand.name} className="size-10 object-contain" /> : <Sparkles className="size-6" />}</span><span>{brand.name}</span></div>;
}
export function BulkSupport({ brand }: { brand: BulkBrand }) {
  return <footer className="mt-8 space-y-2 border-t border-border py-5 text-center text-sm"><p className="font-medium">{brand.attribution}</p><a className="inline-flex flex-wrap items-center justify-center gap-2 text-primary underline-offset-4 hover:underline" href={`tel:+91${brand.phone}`}><Phone className="size-4" />{brand.cta}</a></footer>;
}