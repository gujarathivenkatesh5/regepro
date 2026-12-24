import { useNavigate } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePortfolio } from "@/hooks/use-portfolio";

/** Jump between businesses without going back to the list, while showing the current business card in the rail. */
export function BusinessSwitcher({
  current,
  fallbackName,
  fallbackLocation,
  accountStatus,
}: {
  current: string;
  fallbackName?: string;
  fallbackLocation?: string;
  accountStatus?: string;
}) {
  const navigate = useNavigate();
  const { data = [] } = usePortfolio();
  const active = data.find((b) => b.id === current);
  const name = active?.name || fallbackName || "Business workspace";
  const city = fallbackLocation || active?.bid || "";
  const statusLabel = accountStatus === "active" ? "Active" : accountStatus || "Live";

  if (data.length < 2) {
    return (
      <div className="mb-3 rounded-lg border border-border bg-card px-3 py-2.5">
        <p className="truncate text-[13px] font-semibold leading-tight text-foreground">{name}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {city ? `${city} · ${statusLabel}` : statusLabel}
        </p>
      </div>
    );
  }

  return (
    <div className="mb-3 rounded-lg border border-border bg-card p-1.5">
      <Select
        value={current}
        onValueChange={(id) =>
          navigate({ to: "/manage/$businessId", params: { businessId: id }, search: {} })
        }
      >
        <SelectTrigger
          aria-label="Switch business"
          className="h-auto border-0 bg-transparent px-2 py-1 text-left focus:ring-0"
        >
          <div className="min-w-0 flex-1 text-left">
            <p className="truncate text-[13px] font-semibold leading-tight text-foreground">
              {name}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {city ? `${city} · ${statusLabel}` : statusLabel}
            </p>
          </div>
        </SelectTrigger>
        <SelectContent>
          {data.map((b) => (
            <SelectItem key={b.id} value={b.id}>
              {b.name || "Unnamed business"} · {b.bid}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
