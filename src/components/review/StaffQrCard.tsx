import { AlertTriangle, BadgeCheck, UserRound } from "lucide-react";
import type { StaffLookup } from "@/lib/staff-review-link";

/** Shown at the top of the review page after a staff QR scan: who was scanned, or why the code didn't work. */
export function StaffQrCard({ lookup }: { lookup: StaffLookup }) {
  if (lookup.state === "none") return null;
  if (lookup.state !== "ok") {
    return (
      <section role="alert" className="glass mb-4 flex items-start gap-3 rounded-2xl p-4 text-left">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
        <div>
          <p className="font-medium">
            {lookup.state === "error" ? "We couldn't check this staff QR code" : "This staff QR code isn't active"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {lookup.state === "error"
              ? "Please refresh the page to try again. You can still leave your review below."
              : "It may have been replaced or switched off. You can still leave your review below — no staff member is chosen for you."}
          </p>
        </div>
      </section>
    );
  }
  const s = lookup.staff;
  return (
    <section className="glass mb-4 flex items-center gap-4 rounded-2xl p-4 text-left" aria-label="Staff member from QR code">
      {s.photo ? (
        <img src={s.photo} alt={s.name} className="size-14 shrink-0 rounded-full border-2 border-primary/40 object-cover" />
      ) : (
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <UserRound className="size-7" aria-hidden />
        </span>
      )}
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <BadgeCheck className="size-3.5 text-primary" aria-hidden /> You scanned the QR code of
        </p>
        <p className="truncate text-lg font-semibold">{s.name}</p>
        {s.designation && <p className="truncate text-sm text-primary">{s.designation}</p>}
        {s.departmentName && <p className="truncate text-xs text-muted-foreground">Department: {s.departmentName}</p>}
      </div>
    </section>
  );
}
