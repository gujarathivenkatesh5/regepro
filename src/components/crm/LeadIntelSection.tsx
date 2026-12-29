import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldAlert,
  Star,
  Tag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  readLeadAiPrefs,
  readLeadAmbiguousFlags,
  readLeadDncFlag,
} from "@/lib/crm-lead-assistant";
import { readLeadIntel } from "@/lib/crm-lead-import";
import { sourceLabel } from "@/lib/crm-rules";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";

function safeHttpUrl(raw: string): string | null {
  const s = raw.trim();
  if (/^https?:\/\//i.test(s)) return s;
  return null;
}

function dialFor(phone: string, country?: string | null): string {
  const raw = phone.trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return digits.length >= 7 && digits.length <= 15 ? digits : "";
  if (digits.startsWith("00")) {
    const intl = digits.slice(2);
    return intl.length >= 7 && intl.length <= 15 ? intl : "";
  }
  const stripped = digits.replace(/^0+/, "");
  if (stripped.length < 7 || stripped.length > 15) return "";
  return formatPhoneForWhatsApp(stripped, country).replace(/\D/g, "");
}

function copyVal(text: string) {
  if (!navigator.clipboard?.writeText) {
    toast.error("Could not copy to clipboard");
    return;
  }
  void navigator.clipboard.writeText(text).then(
    () => toast.success("Copied"),
    () => toast.error("Could not copy to clipboard"),
  );
}

const DAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export function LeadIntelSection({
  custom,
  country,
  dnc = false,
}: {
  custom: unknown;
  country?: string | null | undefined;
  dnc?: boolean;
}) {
  const [showRaw, setShowRaw] = useState(false);
  const intel = readLeadIntel(custom);

  const hasRatings = Object.keys(intel.ratingsByPlatform).length > 0;
  const hasContacts = intel.contacts.length > 0;
  const hasLocation = Boolean(
    intel.address || intel.area || intel.city || intel.district || intel.state || intel.country || intel.pincode,
  );
  const hasLinks = Boolean(intel.website || intel.listingUrl);
  const hasMeta = Boolean(
    intel.subcategory || intel.products.length || intel.services.length || intel.yearEstablished,
  );
  const hasHours = Object.keys(intel.openHours).length > 0;
  const hasPhotos = intel.photoCount !== null || intel.photoUrls.length > 0;
  const hasReviews = intel.individualReviews.length > 0;
  const hasExtra = Object.keys(intel.extraFields).length > 0;
  const hasRaw = Object.keys(intel.rawPayload).length > 0 || intel.sourceRecords.length > 0;
  const dncFlag = readLeadDncFlag(custom);
  const effectiveDnc = dnc || dncFlag.active;
  const aiPrefs = readLeadAiPrefs(custom);
  const ambiguousFlags = readLeadAmbiguousFlags(custom, aiPrefs.resolvedAmbiguousFields ?? []);

  if (
    !dnc &&
    !dncFlag.active &&
    ambiguousFlags.length === 0 &&
    !hasRatings &&
    !hasContacts &&
    !hasLocation &&
    !hasLinks &&
    !hasMeta &&
    !hasHours &&
    !hasPhotos &&
    !hasReviews &&
    !hasExtra &&
    !hasRaw
  ) {
    return null;
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-3.5 text-sm sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold text-foreground">
          <Database className="size-4 text-primary" />
          Imported business intelligence
        </p>
        {intel.importMeta?.source_key && (
          <Badge variant="outline" className="text-[11px]">
            {sourceLabel(intel.importMeta.source_key)}
          </Badge>
        )}
      </div>

      {effectiveDnc && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive-container/40 px-2.5 py-2 text-xs text-destructive">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <strong>Do Not Contact hold active.</strong>{" "}
            {dncFlag.reason || "Outreach and WhatsApp sending are blocked for this record."}
          </span>
        </div>
      )}

      {ambiguousFlags.length > 0 && (
        <div className="grid gap-1 rounded-lg border border-warning/50 bg-warning-container/40 px-2.5 py-2 text-xs text-foreground">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-3.5 text-warning" />
            Ambiguous imported values ({ambiguousFlags.length}) — excluded from AI until verified
          </p>
          <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-foreground/90">
            {ambiguousFlags.map((f, i) => (
              <li key={`${f.field}-${i}`}>
                <strong className="capitalize">{f.field.replace(/_/g, " ")}:</strong> {f.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasRatings && (
        <div className="grid gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Ratings by platform</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(intel.ratingsByPlatform).map(([platform, r]) => {
              const cnt = r.review_count ?? r.rating_count;
              return (
                <div
                  key={platform}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs"
                >
                  <span className="font-medium text-foreground">{sourceLabel(platform)}</span>
                  {r.rating !== null && (
                    <span className="inline-flex items-center gap-0.5 font-semibold text-primary tabular-nums">
                      <Star className="size-3 fill-primary text-primary" /> {r.rating}
                    </span>
                  )}
                  {cnt !== null && (
                    <span className="text-muted-foreground tabular-nums">({cnt.toLocaleString()} reviews)</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {hasContacts && (
        <div className="grid gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            All contacts ({intel.contacts.length})
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {intel.contacts.map((c, idx) => {
              const isEmail = c.channel === "email";
              const isWa = c.channel === "whatsapp" && c.whatsapp_verified === true;
              const dial = !isEmail ? dialFor(c.value, country) : "";
              return (
                <li
                  key={`${c.channel}-${c.role}-${c.normalized}-${idx}`}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isEmail ? (
                        <Mail className="size-3 shrink-0 text-muted-foreground" />
                      ) : isWa ? (
                        <MessageCircle className="size-3 shrink-0 text-success" />
                      ) : (
                        <Phone className="size-3 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-medium text-foreground">{c.value}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {c.label} · {sourceLabel(c.source)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!effectiveDnc && isEmail && (
                      <Button asChild size="icon" variant="ghost" className="size-8" aria-label={`Email ${c.value}`}>
                        <a href={`mailto:${c.value}`}><Mail className="size-3.5" /></a>
                      </Button>
                    )}
                    {!effectiveDnc && !isEmail && dial && (
                      <Button asChild size="icon" variant="ghost" className="size-8" aria-label={`Call ${c.value}`}>
                        <a href={`tel:+${dial}`}><Phone className="size-3.5" /></a>
                      </Button>
                    )}
                    {!effectiveDnc && isWa && dial && (
                      <Button asChild size="icon" variant="ghost" className="size-8" aria-label={`WhatsApp ${c.value}`}>
                        <a href={`https://wa.me/${dial}`} target="_blank" rel="noopener noreferrer">
                          <MessageCircle className="size-3.5 text-success" />
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={`Copy ${c.value}`}
                      onClick={() => copyVal(c.value)}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {hasMeta && (
        <div className="grid gap-1.5 text-xs">
          <p className="flex items-center gap-1 font-medium text-muted-foreground">
            <Tag className="size-3" /> Profile details
          </p>
          <div className="flex flex-wrap gap-1.5">
            {intel.subcategory && <Badge variant="secondary">Subcategory: {intel.subcategory}</Badge>}
            {intel.yearEstablished && <Badge variant="outline">Est. {intel.yearEstablished}</Badge>}
            {intel.products.map((p) => (
              <Badge key={`prod-${p}`} variant="outline">{p}</Badge>
            ))}
            {intel.services.map((s) => (
              <Badge key={`svc-${s}`} variant="outline">{s}</Badge>
            ))}
          </div>
        </div>
      )}

      {hasLocation && (
        <div className="grid gap-1 text-xs">
          <p className="flex items-center gap-1 font-medium text-muted-foreground">
            <MapPin className="size-3" /> Location
          </p>
          {intel.address && (
            <p className="break-words text-foreground">{intel.address}</p>
          )}
          <p className="text-muted-foreground">
            {[intel.area, intel.city, intel.district, intel.state, intel.country, intel.pincode]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}

      {hasLinks && (
        <div className="flex flex-wrap gap-2 text-xs">
          {safeHttpUrl(intel.website) && (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs">
              <a href={safeHttpUrl(intel.website)!} target="_blank" rel="noopener noreferrer">
                <Globe className="size-3" /> Website <ExternalLink className="size-3" />
              </a>
            </Button>
          )}
          {safeHttpUrl(intel.listingUrl) && (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs">
              <a href={safeHttpUrl(intel.listingUrl)!} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3" /> Source listing
                {intel.listingId ? ` (${intel.listingId.slice(0, 12)})` : ""}
              </a>
            </Button>
          )}
        </div>
      )}

      {hasHours && (
        <div className="grid gap-1 text-xs">
          <p className="flex items-center gap-1 font-medium text-muted-foreground">
            <Clock className="size-3" /> Operating hours
          </p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {DAY_ORDER.filter((d) => intel.openHours[d]).map((d) => (
              <div key={d} className="flex items-center justify-between rounded border border-border bg-card px-2 py-1">
                <span className="capitalize text-muted-foreground">{d}</span>
                <span className="font-medium text-foreground">{intel.openHours[d]}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {hasPhotos && (
        <div className="grid gap-1 text-xs">
          <p className="flex items-center gap-1 font-medium text-muted-foreground">
            <ImageIcon className="size-3" /> Media &amp; photos
            {intel.photoCount !== null ? ` (${intel.photoCount})` : intel.photoUrls.length ? ` (${intel.photoUrls.length})` : ""}
          </p>
          {intel.photoUrls.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {intel.photoUrls.slice(0, 6).map((url, i) => {
                const safe = safeHttpUrl(url);
                if (!safe) return null;
                return (
                  <a
                    key={`${safe}-${i}`}
                    href={safe}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] text-primary hover:underline"
                  >
                    Photo {i + 1} <ExternalLink className="size-2.5" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      )}

      {hasReviews && (
        <div className="grid gap-1 text-xs">
          <p className="font-medium text-muted-foreground">Imported review snippets</p>
          <ul className="grid gap-1">
            {intel.individualReviews.slice(0, 5).map((rev, i) => (
              <li key={i} className="rounded border border-border bg-card px-2.5 py-1.5 whitespace-pre-wrap break-words">
                {rev}
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasExtra && (
        <div className="grid gap-1 text-xs">
          <p className="font-medium text-muted-foreground">Additional custom fields</p>
          <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {Object.entries(intel.extraFields).map(([k, v]) => (
              <div key={k} className="rounded border border-border bg-card px-2.5 py-1.5">
                <dt className="text-[10px] font-medium text-muted-foreground break-words">{k}</dt>
                <dd className="mt-0.5 break-words [overflow-wrap:anywhere] text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {hasRaw && (
        <div className="border-t border-border pt-2">
          <button
            type="button"
            className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            Original raw imported data
            {intel.sourceRecords.length > 0 && ` (${intel.sourceRecords.length} source record${intel.sourceRecords.length === 1 ? "" : "s"})`}
          </button>
          {showRaw && (
            <div className="mt-2 grid gap-2">
              {Object.entries(intel.rawPayload).length > 0 && (
                <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-card p-2.5 text-[11px] leading-relaxed text-foreground">
                  {JSON.stringify(intel.rawPayload, null, 2)}
                </pre>
              )}
              {intel.importMeta?.warnings && intel.importMeta.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-warning">
                  {intel.importMeta.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
