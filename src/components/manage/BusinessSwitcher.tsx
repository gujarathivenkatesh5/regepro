import { useNavigate } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePortfolio } from "@/hooks/use-portfolio";

/** Jump between businesses without going back to the list. Hidden when there is only one. */
export function BusinessSwitcher({ current }: { current: string }) {
  const navigate = useNavigate();
  const { data = [] } = usePortfolio();
  if (data.length < 2) return null;
  return (
    <div className="mb-4 max-w-xs">
      <Select value={current} onValueChange={(id) => navigate({ to: "/manage/$businessId", params: { businessId: id }, search: {} })}>
        <SelectTrigger aria-label="Switch business"><SelectValue placeholder="Switch business" /></SelectTrigger>
        <SelectContent>
          {data.map((b) => (
            <SelectItem key={b.id} value={b.id}>{b.name || "Unnamed business"} · {b.bid}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
