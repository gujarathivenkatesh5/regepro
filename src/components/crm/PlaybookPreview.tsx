import type { ComponentType } from "react";
import { toast } from "sonner";
import {
  CalendarClock,
  CheckSquare,
  Copy,
  FileText,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  Scale,
  ScanSearch,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type PlaybookSection, type PlaybookSectionKind } from "@/lib/crm-prompts";
import { cn } from "@/lib/utils";

type IconComp = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const SECTION_META: Record<PlaybookSectionKind, { Icon: IconComp; tone: string; tag: string }> = {
  strategy: { Icon: ScanSearch, tone: "border-primary/25 bg-primary/5", tag: "Strategy" },
  whatsapp: { Icon: MessageCircle, tone: "border-success/35 bg-success/5", tag: "WhatsApp ready" },
  email: { Icon: Mail, tone: "border-info/35 bg-info-container/30", tag: "Email ready" },
  call: { Icon: Phone, tone: "border-primary/30 bg-secondary/35", tag: "Call script" },
  proposal: { Icon: FileText, tone: "border-border bg-secondary/25", tag: "Proposal" },
  sequence: { Icon: CalendarClock, tone: "border-border bg-secondary/25", tag: "Cadence" },
  marketing: { Icon: Megaphone, tone: "border-warning/35 bg-warning-container/25", tag: "Campaign hooks" },
  closing: { Icon: Scale, tone: "border-border bg-secondary/30", tag: "Closing guide" },
  checklist: { Icon: CheckSquare, tone: "border-primary/25 bg-secondary/25", tag: "Action checklist" },
};

const LOCALIZED_SUBJECT_RE =
  /^(?:subject|विषय|విషయం|பொருள்|ವಿಷಯ|വിഷയം|বিষয়|বিষয়|વિષય|asunto|objet|betreff|assunto|oggetto)\s*:\s*(.+)$/i;

/** Extracts optional localized `Subject:` line from an email draft so `mailto:` pre-fills subject and body cleanly. */
export function splitEmailDraft(raw: string): { subject: string; body: string } {
  const lines = raw.trim().split("\n");
  const first = (lines[0] ?? "").trim();
  const m = LOCALIZED_SUBJECT_RE.exec(first);
  if (!m) return { subject: "", body: raw.trim() };
  const rest = lines.slice(1).join("\n").trim();
  return { subject: (m[1] ?? "").trim(), body: rest || raw.trim() };
}

function renderTaggedText(text: string) {
  const tokens = text.split(/(\[(?:Fact|Assumption|Estimate|add [^\]]{1,60}|insert [^\]]{1,60}|your [^\]]{1,60})\])/gi);
  return tokens.map((part, idx) => {
    if (!part) return null;
    if (/^\[Fact\]$/i.test(part)) {
      return (
        <Badge key={idx} variant="outline" className="mx-0.5 border-success/40 bg-success/10 px-1.5 py-0 align-middle text-[10px] font-semibold text-success">
          Fact
        </Badge>
      );
    }
    if (/^\[Assumption\]$/i.test(part)) {
      return (
        <Badge key={idx} variant="outline" className="mx-0.5 border-warning/50 bg-warning-container px-1.5 py-0 align-middle text-[10px] font-semibold text-foreground">
          Assumption
        </Badge>
      );
    }
    if (/^\[Estimate\]$/i.test(part)) {
      return (
        <Badge key={idx} variant="outline" className="mx-0.5 border-primary/40 bg-primary/10 px-1.5 py-0 align-middle text-[10px] font-semibold text-primary">
          Estimate
        </Badge>
      );
    }
    if (/^\[(?:add|insert|your)\s+[^\]]+\]$/i.test(part)) {
      return (
        <Badge key={idx} variant="outline" className="mx-0.5 border-dashed border-warning/60 bg-warning-container/60 px-1.5 py-0 align-middle font-mono text-[10px] text-foreground">
          {part}
        </Badge>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function SectionBody({ body }: { body: string }) {
  const lines = body.split("\n");
  return (
    <div className="space-y-2 text-[15px] leading-7 tracking-[0.005em] text-foreground break-words sm:text-[15.5px]">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-2" />;
        const bullet = /^[•\-]\s+(.*)$/.exec(trimmed);
        if (bullet) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-0.5">
              <span className="mt-[0.7rem] size-1.5 shrink-0 rounded-full bg-primary/80" aria-hidden />
              <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{renderTaggedText(bullet[1] ?? "")}</p>
            </div>
          );
        }
        const numbered = /^(\d+[.)]|[1-9]️⃣)\s+(.*)$/.exec(trimmed);
        if (numbered) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-0.5">
              <span className="mt-0.5 shrink-0 text-sm font-semibold tabular-nums text-primary">
                {numbered[1]}
              </span>
              <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{renderTaggedText(numbered[2] ?? "")}</p>
            </div>
          );
        }
        return (
          <p key={i} className="break-words [overflow-wrap:anywhere]">
            {renderTaggedText(trimmed)}
          </p>
        );
      })}
    </div>
  );
}

export function PlaybookPreview({
  sections,
  waDigits,
  recipientEmail,
  doNotContact,
}: {
  sections: PlaybookSection[];
  waDigits: string;
  recipientEmail?: string | null | undefined;
  doNotContact: boolean;
}) {
  return (
    <div className="grid gap-3">
      {sections.map((section, idx) => {
        const lowerHeading = section.heading.toLowerCase();
        const isComplianceHold =
          lowerHeading.includes("compliance") || lowerHeading.includes("do not contact");
        const meta = isComplianceHold
          ? {
              Icon: ShieldAlert,
              tone: "border-destructive/45 bg-destructive-container/40",
              tag: "Compliance hold",
            }
          : SECTION_META[section.kind];
        const Icon = meta.Icon;
        const canSendWa =
          !doNotContact && !isComplianceHold && section.kind === "whatsapp" && Boolean(waDigits);
        const canSendEmail =
          !doNotContact && !isComplianceHold && section.kind === "email" && Boolean(recipientEmail?.trim());
        const emailParts = canSendEmail ? splitEmailDraft(section.body) : null;

        return (
          <section
            key={`${idx}-${section.heading}`}
            className={cn("grid min-w-0 gap-3 rounded-xl border p-4 sm:p-5", meta.tone)}
          >
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 border-b pb-2.5",
                isComplianceHold ? "border-destructive/30" : "border-border/60",
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Icon
                  className={cn("size-4 shrink-0", isComplianceHold ? "text-destructive" : "text-primary")}
                  aria-hidden
                />
                <h4
                  className={cn(
                    "break-words text-[15px] font-semibold leading-snug",
                    isComplianceHold ? "text-destructive" : "text-foreground",
                  )}
                >
                  {section.heading}
                </h4>
                <Badge
                  variant="outline"
                  className={cn(
                    "hidden px-1.5 py-0 text-[10px] font-normal sm:inline-flex",
                    isComplianceHold
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "bg-background/80",
                  )}
                >
                  {meta.tag}
                </Badge>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-[11px]"
                  onClick={() => {
                    void navigator.clipboard.writeText(section.body).then(
                      () => toast.success(`Copied "${section.heading}"`),
                      () => toast.error("Could not copy section"),
                    );
                  }}
                >
                  <Copy className="size-3" /> Copy
                </Button>
                {canSendWa && (
                  <Button asChild size="sm" variant="hero" className="h-7 gap-1 px-2.5 text-[11px]">
                    <a
                      href={`https://wa.me/${waDigits}?text=${encodeURIComponent(section.body)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="size-3" /> Send WhatsApp
                    </a>
                  </Button>
                )}
                {canSendEmail && emailParts && (
                  <Button asChild size="sm" variant="secondary" className="h-7 gap-1 px-2.5 text-[11px]">
                    <a
                      href={`mailto:${encodeURIComponent(recipientEmail!.trim())}?subject=${encodeURIComponent(emailParts.subject)}&body=${encodeURIComponent(emailParts.body)}`}
                    >
                      <Mail className="size-3" /> Open Email
                    </a>
                  </Button>
                )}
              </div>
            </div>
            <SectionBody body={section.body} />
          </section>
        );
      })}
    </div>
  );
}
