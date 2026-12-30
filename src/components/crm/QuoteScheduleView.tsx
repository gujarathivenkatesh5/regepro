import { Badge } from "@/components/ui/badge";
import { formatMoney, roundMoney } from "@/lib/crm-rules";
import { groupQuoteItemsBySession, type MultiSessionQuoteItem } from "@/lib/multi-session-quote";

/**
 * Shared customer & print renderer for quotations.
 * Groups by Day -> Session when multi-session metadata is present,
 * and falls back cleanly to a single standard line-item table otherwise.
 */
export function QuoteScheduleView({
  items,
  currency,
  showTeam = false,
}: {
  items: readonly MultiSessionQuoteItem[];
  currency: string;
  showTeam?: boolean;
}) {
  const analysis = groupQuoteItemsBySession(items);

  if (!analysis.isMultiSession) {
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] tabular-nums text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-2 pr-2">Item</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Price</th>
              <th className="py-2 text-right">Tax</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={n} className="border-b border-border/60 align-top">
                <td className="py-2 pr-2">
                  <p className="font-medium">{i.name}</p>
                  {i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}
                </td>
                <td className="py-2 text-right">
                  {i.qty}
                  {i.unit ? ` ${i.unit}` : ""}
                </td>
                <td className="py-2 text-right">{formatMoney(i.price, currency)}</td>
                <td className="py-2 text-right">{i.tax}%</td>
                <td className="py-2 text-right">
                  {formatMoney(roundMoney(i.qty * i.price), currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {analysis.days.map((day) => (
        <section
          key={`${day.dayNumber}-${day.dayLabel}`}
          className="grid gap-3 rounded-xl border border-border/80 bg-surface-alt/20 p-3.5 print:break-inside-avoid"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
            <div>
              <h3 className="font-semibold text-foreground">
                {day.dayLabel}
                {day.dayDate
                  ? day.endDate && day.endDate !== day.dayDate
                    ? ` · ${day.dayDate} → ${day.endDate}`
                    : ` · ${day.dayDate}`
                  : ""}
              </h3>
              {day.location && <p className="text-xs text-muted-foreground">{day.location}</p>}
            </div>
            <span className="text-sm font-semibold tabular-nums">
              {formatMoney(day.clientSubtotal, currency)}
            </span>
          </div>

          <div className="grid gap-2.5">
            {day.sessions.map((ses) => (
              <div
                key={ses.sessionKey}
                className="rounded-lg border border-border/60 bg-card/60 p-2.5"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-foreground">{ses.sessionName}</span>
                    {ses.sessionDate && ses.sessionDate !== day.dayDate && (
                      <Badge variant="secondary">{ses.sessionDate}</Badge>
                    )}
                    {ses.sessionType && <Badge variant="outline">{ses.sessionType}</Badge>}
                    {(ses.startTime || ses.endTime) && (
                      <span className="text-muted-foreground tabular-nums">
                        {ses.startTime || "—"}
                        {ses.endTime ? ` – ${ses.endTime}` : ""}
                      </span>
                    )}
                    {ses.location && ses.location !== day.location && (
                      <span className="text-muted-foreground">· {ses.location}</span>
                    )}
                  </div>
                  <span className="font-medium tabular-nums">
                    {formatMoney(ses.clientSubtotal, currency)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-xs tabular-nums">
                    <thead className="border-b border-border/60 text-left text-muted-foreground">
                      <tr>
                        <th className="py-1 pr-2">Service / Deliverable</th>
                        <th className="py-1 text-right">Qty</th>
                        <th className="py-1 text-right">Rate</th>
                        <th className="py-1 text-right">Tax</th>
                        <th className="py-1 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ses.items.map((it, idx) => (
                        <tr key={idx} className="border-b border-border/40 align-top last:border-0">
                          <td className="py-1.5 pr-2">
                            <span className="font-medium text-foreground">{it.name}</span>
                            {it.item_type && it.item_type !== "service" && (
                              <Badge variant="outline" className="ml-1.5 px-1 py-0 text-[10px] capitalize">
                                {it.item_type}
                              </Badge>
                            )}
                            {it.service_role &&
                              it.service_role.toLowerCase() !== it.name.toLowerCase() && (
                                <span className="ml-1.5 text-[11px] text-muted-foreground">
                                  ({it.service_role})
                                </span>
                              )}
                            {it.description && (
                              <p className="text-[11px] text-muted-foreground">{it.description}</p>
                            )}
                            {showTeam && (it.assigned_staff_names?.length || it.resources?.length) ? (
                              <p className="text-[11px] text-muted-foreground">
                                {it.assigned_staff_names?.length
                                  ? `Team: ${it.assigned_staff_names.join(", ")}`
                                  : ""}
                                {it.assigned_staff_names?.length && it.resources?.length ? " · " : ""}
                                {it.resources?.length ? `Resources: ${it.resources.join(", ")}` : ""}
                              </p>
                            ) : null}
                          </td>
                          <td className="py-1.5 text-right">
                            {it.qty}
                            {it.unit ? ` ${it.unit}` : ""}
                          </td>
                          <td className="py-1.5 text-right">{formatMoney(it.price, currency)}</td>
                          <td className="py-1.5 text-right">{it.tax}%</td>
                          <td className="py-1.5 text-right font-medium">
                            {formatMoney(roundMoney(it.qty * it.price), currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      {analysis.ungroupedItems.length > 0 && (
        <QuoteScheduleView items={analysis.ungroupedItems} currency={currency} showTeam={showTeam} />
      )}
    </div>
  );
}
