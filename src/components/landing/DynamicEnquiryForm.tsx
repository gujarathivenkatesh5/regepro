import { useMemo, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  buildLeadPayloadFromFields,
  resolveEnquiryFields,
  type EnquiryField,
  type MappedLeadPayload,
} from "@/lib/enquiry-fields";
import { phoneDigits } from "@/lib/growth-rules";
import { safeExternalLink, type Section } from "@/lib/landing";

export function DynamicEnquiryForm({
  section,
  whatsapp,
  country,
  businessName,
  preview,
  compact,
  onLead,
}: {
  section: Section;
  whatsapp?: string;
  country?: string | null | undefined;
  businessName?: string;
  preview?: boolean;
  compact?: boolean;
  onLead?: (v: MappedLeadPayload) => Promise<void>;
}) {
  const fields = useMemo(() => resolveEnquiryFields(section), [section]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [lastPayload, setLastPayload] = useState<MappedLeadPayload | null>(null);
  const sent = useRef(false);

  const isYes = (k: string) => /^y/i.test(section.settings[k] ?? "");
  const consentText =
    (section.settings["consentText"] ?? "").trim() ||
    "I agree that this business may contact me about my enquiry.";
  const thankYouTitle =
    (section.settings["thankYouTitle"] ?? "").trim() || "Thank you! Your enquiry was sent.";
  const thankYouBody =
    (section.settings["thankYouBody"] ?? "").trim() || "The business will contact you soon.";
  const redirectUrl = safeExternalLink(section.settings["redirectUrl"] ?? "");
  const showWaBtn = isYes("whatsappFollowup") && !!phoneDigits(whatsapp ?? "", country);

  const setVal = (id: string, val: string) => setValues((prev) => ({ ...prev, [id]: val }));
  const toggleMulti = (id: string, opt: string) => {
    setValues((prev) => {
      const current = (prev[id] ?? "")
        .split(", ")
        .map((x) => x.trim())
        .filter(Boolean);
      const next = current.includes(opt) ? current.filter((x) => x !== opt) : [...current, opt];
      return { ...prev, [id]: next.join(", ") };
    });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (preview || !onLead || busy || sent.current) return;

    for (const f of fields) {
      if (f.required && !(values[f.id] ?? "").trim()) {
        toast.error(`Please fill in "${f.label}".`);
        return;
      }
    }
    const payload = buildLeadPayloadFromFields(fields, values);
    if (!payload.name.trim()) {
      toast.error("Please enter your name.");
      return;
    }
    if (!payload.phone.trim() && !payload.email.trim()) {
      toast.error("Please add a phone number or email address.");
      return;
    }
    if (!consent) {
      toast.error("Please agree to be contacted about your enquiry.");
      return;
    }

    setBusy(true);
    try {
      await onLead(payload);
      sent.current = true;
      setLastPayload(payload);
      setDone(true);
      if (redirectUrl && redirectUrl.startsWith("https://")) {
        window.setTimeout(() => {
          window.location.assign(redirectUrl);
        }, 1200);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send your enquiry");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const waHref = `https://wa.me/${phoneDigits(whatsapp ?? "", country)}?text=${encodeURIComponent(
      `Hi ${businessName ?? ""}, I just sent an enquiry (${lastPayload?.name ?? ""}${
        lastPayload?.interest ? ` — ${lastPayload.interest}` : ""
      }).`,
    )}`;
    return (
      <div className={compact ? "py-4 text-center" : "glass rounded-2xl p-8 text-center"}>
        <CheckCircle2 className="mx-auto size-10 text-success" />
        <h2 className="mt-3 text-xl font-semibold">{thankYouTitle}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{thankYouBody}</p>
        {showWaBtn && (
          <Button asChild variant="hero" size="sm" className="mt-4">
            <a href={waHref} target="_blank" rel="noopener noreferrer">
              <MessageCircle /> Chat on WhatsApp
            </a>
          </Button>
        )}
      </div>
    );
  }

  const renderField = (field: EnquiryField) => {
    const id = `ef-${section.id}-${field.id}`;
    const value = values[field.id] ?? "";
    const span = field.width === "half" ? "" : "sm:col-span-2";
    const labelNode = (
      <Label htmlFor={id} className={compact ? "text-xs" : undefined}>
        {field.label}
        {field.required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
    );

    if (field.type === "textarea") {
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          {labelNode}
          <Textarea
            id={id}
            rows={3}
            required={field.required}
            maxLength={2000}
            placeholder={field.placeholder}
            value={value}
            onChange={(e) => setVal(field.id, e.target.value)}
          />
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === "select") {
      const selectedValue = field.options.includes(value) ? value : "";
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          {labelNode}
          <select
            id={id}
            aria-label={field.label}
            required={field.required}
            value={selectedValue}
            onChange={(e) => setVal(field.id, e.target.value)}
            className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">{field.placeholder || `Choose ${field.label.toLowerCase()}`}</option>
            {field.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === "chips") {
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>
            {field.label}
            {field.required && <span className="ml-0.5 text-destructive">*</span>}
          </span>
          <div className="flex flex-wrap gap-2">
            {field.options.map((opt) => {
              const active = value === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setVal(field.id, active ? "" : opt)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === "radio") {
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>
            {field.label}
            {field.required && <span className="ml-0.5 text-destructive">*</span>}
          </span>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {field.options.map((opt) => (
              <label
                key={opt}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                  value === opt ? "border-primary bg-primary/10" : "border-border"
                }`}
              >
                <input
                  type="radio"
                  name={id}
                  checked={value === opt}
                  onChange={() => setVal(field.id, opt)}
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === "checkbox") {
      const selected = value
        .split(", ")
        .map((x) => x.trim())
        .filter(Boolean);
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>
            {field.label}
            {field.required && <span className="ml-0.5 text-destructive">*</span>}
          </span>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {field.options.map((opt) => (
              <label
                key={opt}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <Checkbox
                  checked={selected.includes(opt)}
                  onCheckedChange={() => toggleMulti(field.id, opt)}
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === "yes_no") {
      return (
        <div key={field.id} className={`grid gap-1.5 ${span}`}>
          <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>
            {field.label}
            {field.required && <span className="ml-0.5 text-destructive">*</span>}
          </span>
          <div className="flex gap-2">
            {["Yes", "No"].map((opt) => (
              <button
                key={opt}
                type="button"
                aria-pressed={value === opt}
                onClick={() => setVal(field.id, value === opt ? "" : opt)}
                className={`rounded-full border px-4 py-1.5 text-sm font-medium ${
                  value === opt
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-secondary/40 text-muted-foreground"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
          {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
        </div>
      );
    }

    const inputType =
      field.type === "phone"
        ? "tel"
        : field.type === "email"
          ? "email"
          : field.type === "number"
            ? "number"
            : field.type === "date"
              ? "date"
              : field.type === "time"
                ? "time"
                : "text";

    return (
      <div key={field.id} className={`grid gap-1.5 ${span}`}>
        {labelNode}
        <Input
          id={id}
          type={inputType}
          required={field.required}
          maxLength={field.type === "phone" ? 30 : field.type === "email" ? 255 : 500}
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => setVal(field.id, e.target.value)}
        />
        {field.helpText && <p className="text-[11px] text-muted-foreground">{field.helpText}</p>}
      </div>
    );
  };

  return (
    <form
      onSubmit={submit}
      className={
        compact
          ? "mt-3 grid gap-3 text-left"
          : "glass mx-auto grid max-w-2xl gap-4 rounded-2xl p-6 text-left"
      }
    >
      {!compact && (
        <div>
          <h2 className="text-2xl font-bold">{section.title || "Send an enquiry"}</h2>
          {section.subtitle && <p className="text-sm text-muted-foreground">{section.subtitle}</p>}
        </div>
      )}
      {fields.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No enquiry fields added yet. Open Form Builder to add custom fields.
        </p>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2">{fields.map(renderField)}</div>
      )}
      <label className="flex items-start gap-3 text-sm">
        <Checkbox
          checked={consent}
          onCheckedChange={(v) => setConsent(v === true)}
          className="mt-0.5"
        />
        <span className={compact ? "text-xs text-muted-foreground" : undefined}>{consentText}</span>
      </label>
      <Button
        type="submit"
        variant="hero"
        size={compact ? "default" : "lg"}
        disabled={busy || preview || fields.length === 0}
      >
        <Send /> {busy ? "Sending…" : section.settings["button"] || "Send enquiry"}
      </Button>
      {preview && (
        <p className="text-center text-xs text-muted-foreground">
          Preview — the form works on the published page.
        </p>
      )}
    </form>
  );
}
