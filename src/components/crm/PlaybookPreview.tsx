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

export const MAX_OUTBOUND_URL_LEN = 2000;

export function copyTextSafely(text: string, successMsg: string, errorMsg: string) {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    toast.error(errorMsg);
    return;
  }
  try {
    void navigator.clipboard.writeText(text).then(
      () => toast.success(successMsg),
      () => toast.error(errorMsg),
    );
  } catch {
    toast.error(errorMsg);
  }
}

const LOCALIZED_SUBJECT_RE =
  /^(?:\*{1,2})?(?:subject|विषय|విషయం|பொருள்|ವಿಷಯ|വിഷയം|বিষয়|বিষয়|વિષય|ਵਿਸ਼ਾ|ਵਿਸ਼ਾ|ବିଷୟ|موضوع|тема|subjek|onderwerp|konu|temat|asunto|objet|betreff|assunto|oggetto|件名|주제|主题|主題)(?:(?:\*{1,2})?\s*:|:\s*(?:\*{1,2})?)\s*(.+)$/i;

const COMPLIANCE_HEADING_RE =
  /compliance|do[\s-]+not[\s-]+contact|\bdnc\b|opt[\s-]?out|suppression|contact hold|अनुपालन|संपर्क न करें|సంప్రదించవద్దు|தொடர்பு கொள்ள வேண்டாம்|ಸಂಪರ್ಕಿಸಬೇಡಿ|ബന്ധപ്പെടരുത്|যোগাযোগ করবেন না|સંપર્ક ન કરો|ਸੰਪਰਕ ਨਾ ਕਰੋ|ଯୋଗାଯୋଗ କରନ୍ତୁ ନାହିଁ|ممنوع التواصل|عدم التواصل|تماس نگیرید|не связываться|no contactar|ne pas contacter|nicht kontaktieren|não contactar|non contattare|jangan hubungi|niet contacteren|iletişime geçmeyin|nie kontaktować/i;

const PLACEHOLDER_TOKEN_SRC =
  "(?:add\\s+[^\\[\\]\\n]{1,60}|insert\\s+[^\\[\\]\\n]{1,60}|your\\s+[^\\[\\]\\n]{1,60}|price|date|time|link|url|phone|email|discount|offer|amount|schedule|name|slot|testimonial|deadline|rating)";

const TAG_SPLIT_RE = new RegExp(`(\\[(?:Fact|Assumption|Estimate|${PLACEHOLDER_TOKEN_SRC})\\])`, "gi");
const PLACEHOLDER_EXACT_RE = new RegExp(`^\\[${PLACEHOLDER_TOKEN_SRC}\\]$`, "i");

/** Extracts optional localized `Subject:` line from an email draft so `mailto:` pre-fills subject and body cleanly. */
export function splitEmailDraft(raw: string): { subject: string; body: string } {
  const cleaned = raw.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r?\n/);
  const firstIdx = lines.findIndex((line) => line.trim().length > 0);
  if (firstIdx < 0) return { subject: "", body: "" };

  let first = lines[firstIdx]!.trim();
  if (/^\*\*(.+)\*\*$/.test(first)) {
    first = first.slice(2, -2).trim();
  } else if (/^\*([^*]+)\*$/.test(first)) {
    first = first.slice(1, -1).trim();
  }

  const m = LOCALIZED_SUBJECT_RE.exec(first);
  if (!m) return { subject: "", body: cleaned.trim() };
  let subject = (m[1] ?? "").trim();
  if (/^\*\*(.+)\*\*$/.test(subject)) {
    subject = subject.slice(2, -2).trim();
  } else if (/^\*([^*]+)\*$/.test(subject)) {
    subject = subject.slice(1, -1).trim();
  }
  const rest = lines.slice(firstIdx + 1).join("\n").trim();
  return { subject, body: rest || cleaned.trim() };
}

function renderTaggedText(text: string) {
  const tokens = text.split(TAG_SPLIT_RE);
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
    if (PLACEHOLDER_EXACT_RE.test(part)) {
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
        const bullet = /^[•\-*]\s+(.*)$/.exec(trimmed);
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
  isDoNotContact,
  onOpenWhatsApp,
  onOpenEmail,
}: {
  sections: PlaybookSection[];
  waDigits: string;
  recipientEmail?: string | null | undefined;
  doNotContact: boolean;
  isDoNotContact?: boolean | undefined;
  onOpenWhatsApp?: ((body: string, url: string) => void) | undefined;
  onOpenEmail?: ((subject: string, body: string, url: string) => void) | undefined;
}) {
  const blocked = Boolean(doNotContact || isDoNotContact);
  const dncConfirmed = isDoNotContact ?? doNotContact;

  return (
    <div className="grid gap-3">
      {sections.map((section, idx) => {
        const isComplianceHold =
          COMPLIANCE_HEADING_RE.test(section.heading) ||
          (dncConfirmed && (section.kind === "whatsapp" || section.kind === "email"));
        const meta = isComplianceHold
          ? {
              Icon: ShieldAlert,
              tone: "border-destructive/45 bg-destructive-container/40",
              tag: "Compliance hold",
            }
          : SECTION_META[section.kind];
        const Icon = meta.Icon;
        const canSendWa =
          !blocked &&
          !isComplianceHold &&
          (section.kind === "whatsapp" || section.kind === "proposal") &&
          Boolean(waDigits);
        const canSendEmail =
          !blocked &&
          !isComplianceHold &&
          (section.kind === "email" || section.kind === "proposal") &&
          Boolean(recipientEmail?.trim());
        const emailParts = canSendEmail ? splitEmailDraft(section.body) : null;
        const waUrl = canSendWa
          ? `https://wa.me/${waDigits}?text=${encodeURIComponent(section.body)}`
          : "";
        const mailUrl =
          canSendEmail && emailParts
            ? `mailto:${encodeURIComponent(recipientEmail!.trim())}?subject=${encodeURIComponent(emailParts.subject || section.heading)}&body=${encodeURIComponent(emailParts.body)}`
            : "";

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
              <div className="flex min-w-[160px] flex-1 items-center gap-2">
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
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]"
                  onClick={() =>
                    copyTextSafely(
                      section.body,
                      `Copied "${section.heading}"`,
                      "Could not copy section",
                    )
                  }
                >
                  <Copy className="size-3" /> Copy
                </Button>
                {canSendWa &&
                  (waUrl.length > MAX_OUTBOUND_URL_LEN ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]"
                      onClick={() =>
                        toast.warning(
                          "This message is too long for a direct WhatsApp link (over 2,000 characters encoded). Click Copy and paste it into WhatsApp.",
                        )
                      }
                    >
                      <MessageCircle className="size-3" /> Send WhatsApp
                    </Button>
                  ) : onOpenWhatsApp ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]"
                      onClick={() => onOpenWhatsApp(section.body, waUrl)}
                    >
                      <MessageCircle className="size-3" /> Send WhatsApp
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="hero" className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]">
                      <a href={waUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="size-3" /> Send WhatsApp
                      </a>
                    </Button>
                  ))}
                {canSendEmail &&
                  emailParts &&
                  (mailUrl.length > MAX_OUTBOUND_URL_LEN ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]"
                      onClick={() =>
                        toast.warning(
                          "This email is too long for a direct email link (over 2,000 characters encoded). Click Copy and paste it into your email app.",
                        )
                      }
                    >
                      <Mail className="size-3" /> Open Email
                    </Button>
                  ) : onOpenEmail ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]"
                      onClick={() =>
                        onOpenEmail(emailParts.subject || section.heading, emailParts.body, mailUrl)
                      }
                    >
                      <Mail className="size-3" /> Open Email
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="secondary" className="min-h-8 min-h-8 gap-1 px-2.5 text-[11px]">
                      <a href={mailUrl}>
                        <Mail className="size-3" /> Open Email
                      </a>
                    </Button>
                  ))}
              </div>
            </div>
            <SectionBody body={section.body} />
          </section>
        );
      })}
    </div>
  );
}
