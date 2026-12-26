import { LogoMark } from "@/components/brand/LogoMark";
import type { BulkBrand } from "@/lib/bulk-qr/rules";

export function BulkIdentity({ brand }: { brand: BulkBrand }) {
  return (
    <div className="flex items-center gap-3 font-semibold">
      {brand.logo ? (
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-card ring-1 ring-border">
          <img src={brand.logo} alt={brand.name} className="size-10 object-contain" />
        </span>
      ) : (
        <LogoMark className="size-10 shrink-0" />
      )}
      <span>{brand.name}</span>
    </div>
  );
}
