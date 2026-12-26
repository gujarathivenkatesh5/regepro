import { BookOpen, CalendarCheck, Dices, Printer, Share2, ShieldCheck, Smartphone, Upload } from "lucide-react";

const GUIDES = [
  {
    icon: Smartphone,
    title: "1. Design & launch your first card",
    steps: [
      "Open Stamp Cards → New stamp card (or pick one of the 15 StampPass 1.4.2 ready-made designs under Design).",
      "Choose your stamp seal style (Ink seal, Badge, or Postage stamp), icon, slot shape, strip pattern, and optional seal watermark.",
      "Click Save design & rules. Both Apple Wallet and Google Wallet previews update immediately.",
    ],
  },
  {
    icon: ShieldCheck,
    title: "2. Counter stamping & phone swipe redemption",
    steps: [
      "Earning always stays with staff or your rotating Counter QR display — customers can never stamp themselves.",
      "When a reward is ready, customers can swipe right on their own phone in front of staff to trigger the live ticking Used proof screen.",
      "Use the 15-minute phone redemption metric in Design to verify recent self-redemptions.",
    ],
  },
  {
    icon: Printer,
    title: "3. Posters & foldable table tents (Print Kit)",
    steps: [
      "Pick Classic, Bold, Framed, Minimal, or Foldable A4 Table Tent under Design → Print Kit.",
      "Every poster automatically includes a tracked QR code (?src=poster_bold, ?src=tent) so reports show which placements convert best.",
      "Print on A4 paper (or Save as PDF). Table tents include dashed fold lines and an upside-down back panel.",
    ],
  },
  {
    icon: Dices,
    title: "4. Spin-to-Win & Streak Challenges",
    steps: [
      "Spin-to-Win draws weighted prizes strictly on the server. Mark 'Better luck next time' as a blank slot so customers have nothing to redeem.",
      "Challenges reward daily streaks with optional rest days, closed weekdays, a wait delay before a day counts, and an evening reminder.",
    ],
  },
  {
    icon: Share2,
    title: "5. Share Kit & website widgets",
    steps: [
      "Generate a 1080×1920 Instagram Story PNG with tracked QR code ready to post directly.",
      "Copy any of the 5 embeddable HTML widgets (card, button, outline, banner, corner badge) with zero JavaScript needed.",
    ],
  },
  {
    icon: CalendarCheck,
    title: "6. Automations, birthday gifts & quiet hours",
    steps: [
      "Enable Birthday rewards, Win-back nudges, and Challenge evening reminders under Automations.",
      "Set Quiet Hours (e.g., 21:00–08:00) and weekly message limits (1–3/week) so customers never feel spammed.",
    ],
  },
  {
    icon: Upload,
    title: "7. Bulk CSV customer import",
    steps: [
      "Save any spreadsheet as CSV (comma, semicolon, or tab separated — UTF-8 BOM supported).",
      "Under Import CSV, choose whether to import customers only or enrol them straight into a Stamp, Spin, or Challenge card.",
    ],
  },
];

/** In-app StampPass 1.4.2 Guides library explaining every loyalty workflow step by step. */
export function StampPassGuides() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {GUIDES.map((g) => {
        const Icon = g.icon;
        return (
          <article key={g.title} className="rounded-2xl border border-border bg-card p-4 shadow-xs">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4" aria-hidden />
              </span>
              {g.title}
            </h3>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-muted-foreground">
              {g.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </article>
        );
      })}
      <div className="flex items-center gap-2 rounded-2xl border border-dashed border-border p-4 text-xs text-muted-foreground md:col-span-2">
        <BookOpen className="size-4 shrink-0 text-primary" aria-hidden />
        <span>
          Payment gateways and licensing are intentionally excluded from StampPass cloning — ReviewGeniePro manages subscriptions and billing centrally.
        </span>
      </div>
    </div>
  );
}
