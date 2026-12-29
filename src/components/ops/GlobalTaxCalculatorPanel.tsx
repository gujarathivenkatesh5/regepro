import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Globe2, ReceiptText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard } from "@/components/manage/shared";
import {
  calculateGlobalTax,
  convertCurrency,
  formatGlobalMoney,
  getTaxPreset,
  GLOBAL_TAX_PRESETS,
  REFERENCE_FX_PER_USD,
} from "@/lib/global-tax-rules";
import { capabilityProgress, WORLDWIDE_CAPABILITIES } from "@/lib/global-readiness";

const CURRENCIES = Object.keys(REFERENCE_FX_PER_USD);

/**
 * Interactive Worldwide Tax (GST / VAT / Sales Tax), Multi-Currency Converter,
 * and Global All-in-One Expansion Readiness panel.
 */
export function GlobalTaxCalculatorPanel({
  defaultCurrency = "INR",
}: {
  defaultCurrency?: string;
}) {
  const initialCountry =
    GLOBAL_TAX_PRESETS.find((p) => p.currency === defaultCurrency.toUpperCase())?.countryIso ??
    "IN";
  const [countryIso, setCountryIso] = useState(initialCountry);
  const preset = useMemo(() => getTaxPreset(countryIso), [countryIso]);
  const [rate, setRate] = useState<string>(String(preset.standardRate));
  const [amount, setAmount] = useState("1000");
  const [inclusive, setInclusive] = useState(preset.defaultInclusive);
  const [interstate, setInterstate] = useState(false);
  const [reverseCharge, setReverseCharge] = useState(false);
  const [targetCurrency, setTargetCurrency] = useState(preset.currency === "USD" ? "EUR" : "USD");

  useEffect(() => {
    const nextIso =
      GLOBAL_TAX_PRESETS.find((p) => p.currency === defaultCurrency.toUpperCase())?.countryIso ??
      "IN";
    const nextPreset = getTaxPreset(nextIso);
    setCountryIso(nextIso);
    setRate(String(nextPreset.standardRate));
    setInclusive(nextPreset.defaultInclusive);
    setTargetCurrency(nextPreset.currency === "USD" ? "EUR" : "USD");
  }, [defaultCurrency]);

  const calc = useMemo(
    () =>
      calculateGlobalTax({
        amount: Number(amount) || 0,
        rate: Number(rate) || 0,
        inclusive,
        preset,
        interstate,
        reverseCharge,
      }),
    [amount, rate, inclusive, preset, interstate, reverseCharge],
  );

  const convertedTotal = useMemo(
    () => convertCurrency(calc.total, preset.currency, targetCurrency),
    [calc.total, preset.currency, targetCurrency],
  );

  const progress = capabilityProgress();

  function pickCountry(iso: string) {
    const next = getTaxPreset(iso);
    setCountryIso(iso);
    setRate(String(next.standardRate));
    setInclusive(next.defaultInclusive);
    setInterstate(false);
    setReverseCharge(false);
    setTargetCurrency(next.currency === "USD" ? "EUR" : "USD");
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Global tax & multi-currency preview"
        description="Preview GST, VAT, Sales Tax, JCT, reverse charge, and cross-border currency totals for 16 country regimes."
        actions={
          <Badge variant="outline" className="gap-1">
            <Globe2 className="size-3.5 text-primary" /> {preset.eInvoiceStandard}
          </Badge>
        }
      >
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="gt-country">Country / tax regime</Label>
              <select
                id="gt-country"
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={countryIso}
                onChange={(e) => pickCountry(e.target.value)}
              >
                {GLOBAL_TAX_PRESETS.map((p) => (
                  <option key={p.countryIso} value={p.countryIso}>
                    {p.countryName} ({p.taxLabel} · {p.currency})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gt-amount">Amount ({preset.currency})</Label>
              <Input
                id="gt-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gt-rate">{preset.taxLabel} rate (%)</Label>
              <Input
                id="gt-rate"
                inputMode="decimal"
                value={rate}
                disabled={reverseCharge || preset.taxSystem === "none"}
                onChange={(e) => setRate(e.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {[...new Set([...preset.reducedRates, preset.standardRate])]
                  .sort((a, b) => a - b)
                  .map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRate(String(r))}
                      className={`inline-flex min-h-7 items-center rounded-md border px-2 py-1 text-[11px] transition-colors ${
                        Number(rate) === r
                          ? "border-primary bg-primary/15 font-medium text-primary"
                          : "border-border text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      {r}%
                    </button>
                  ))}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
              <span>Price includes {preset.taxLabel}</span>
              <Switch className="shrink-0" checked={inclusive} onCheckedChange={setInclusive} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
              <span>B2B reverse charge</span>
              <Switch className="shrink-0" checked={reverseCharge} onCheckedChange={setReverseCharge} />
            </label>
            {preset.splitMode === "gst_in" && (
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm sm:col-span-2">
                <span>Inter-state supply (IGST instead of CGST + SGST)</span>
                <Switch className="shrink-0" checked={interstate} onCheckedChange={setInterstate} />
              </label>
            )}
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="gt-fx">Convert total to</Label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="gt-fx"
                  className="h-9 min-w-[120px] flex-1 rounded-md border border-input bg-card px-2 text-base sm:text-sm"
                  value={targetCurrency}
                  onChange={(e) => setTargetCurrency(e.target.value)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-sm font-semibold tabular-nums">
                  <ArrowRightLeft className="size-3.5 text-primary" />
                  {formatGlobalMoney(convertedTotal, targetCurrency)}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Reference FX preview only; live customer checkouts settle at payment-processor
                rates.
              </p>
            </div>
          </div>

          <div
            className="rounded-xl border border-border bg-surface-alt/50 p-4 text-sm"
            dir={preset.rtl ? "rtl" : "ltr"}
          >
            <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ReceiptText className="size-4 text-primary" /> {preset.invoiceTitle}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{preset.taxIdLabel}</span>
            </div>
            <dl className="grid gap-1.5 tabular-nums">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{formatGlobalMoney(calc.subtotal, preset.currency)}</dd>
              </div>
              {calc.lines.map((l) => (
                <div key={l.label} className="flex justify-between">
                  <dt className="text-muted-foreground">
                    {l.label} ({l.rate}%)
                  </dt>
                  <dd>{formatGlobalMoney(l.amount, preset.currency)}</dd>
                </div>
              ))}
              <div className="mt-2 flex justify-between border-t border-border/60 pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd>{formatGlobalMoney(calc.total, preset.currency)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-muted-foreground">
              Fiscal format: {preset.eInvoiceStandard}
              {preset.rtl ? " · RTL invoice layout ready" : ""}
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Worldwide all-in-one roadmap"
        description={`${progress.live} live · ${progress.foundation} foundation built · ${progress.planned} planned across global finance, inbox, compliance, AI, and ecosystem.`}
      >
        <div className="grid gap-2.5 sm:grid-cols-2">
          {WORLDWIDE_CAPABILITIES.map((cap) => (
            <div
              key={cap.id}
              className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface-alt/40 p-3 text-sm"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold">{cap.title}</span>
                  <div className="flex items-center gap-1">
                    <Badge variant="outline" className="text-[10px]">
                      {cap.priority}
                    </Badge>
                    <Badge
                      variant={
                        cap.status === "live"
                          ? "default"
                          : cap.status === "foundation"
                            ? "secondary"
                            : "outline"
                      }
                      className="text-[10px] capitalize"
                    >
                      {cap.status}
                    </Badge>
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{cap.summary}</p>
              </div>
              <span className="text-[11px] text-muted-foreground">{cap.area}</span>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
