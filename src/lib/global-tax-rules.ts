// Pure worldwide tax, invoice labeling, and multi-currency conversion rules.
// Safe in browser and server. Tests: src/test/global-tax-rules.test.ts.
import { formatMoneyIntl } from "./world-locale";

export type TaxSystem = "gst" | "vat" | "sales_tax" | "consumption_tax" | "none";

export type TaxPreset = {
  countryIso: string;
  countryName: string;
  currency: string;
  taxSystem: TaxSystem;
  taxLabel: string; // e.g. GST, VAT, Sales Tax, JCT
  taxIdLabel: string; // e.g. GSTIN, VAT ID, EIN, ABN, TRN
  invoiceTitle: string; // e.g. Tax Invoice, VAT Invoice
  standardRate: number; // percent 0..100
  reducedRates: number[];
  defaultInclusive: boolean;
  splitMode: "none" | "gst_in" | "canada_hst";
  eInvoiceStandard: string; // e.g. IRP e-Invoice, Peppol, ZATCA, HMRC MTD
  rtl?: boolean;
};

export const GLOBAL_TAX_PRESETS: readonly TaxPreset[] = [
  {
    countryIso: "IN",
    countryName: "India",
    currency: "INR",
    taxSystem: "gst",
    taxLabel: "GST",
    taxIdLabel: "GSTIN",
    invoiceTitle: "Tax Invoice",
    standardRate: 18,
    reducedRates: [0, 5, 12, 28],
    defaultInclusive: true,
    splitMode: "gst_in",
    eInvoiceStandard: "IRP e-Invoice / HSN",
  },
  {
    countryIso: "US",
    countryName: "United States",
    currency: "USD",
    taxSystem: "sales_tax",
    taxLabel: "Sales Tax",
    taxIdLabel: "EIN / Tax ID",
    invoiceTitle: "Invoice",
    standardRate: 8.25,
    reducedRates: [0, 4, 6, 7],
    defaultInclusive: false,
    splitMode: "none",
    eInvoiceStandard: "1099 / Sales Tax Nexus",
  },
  {
    countryIso: "GB",
    countryName: "United Kingdom",
    currency: "GBP",
    taxSystem: "vat",
    taxLabel: "VAT",
    taxIdLabel: "VAT Reg No",
    invoiceTitle: "VAT Invoice",
    standardRate: 20,
    reducedRates: [0, 5],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "HMRC Making Tax Digital",
  },
  {
    countryIso: "AE",
    countryName: "United Arab Emirates",
    currency: "AED",
    taxSystem: "vat",
    taxLabel: "VAT",
    taxIdLabel: "TRN",
    invoiceTitle: "Tax Invoice",
    standardRate: 5,
    reducedRates: [0],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "FTA e-Invoicing",
    rtl: true,
  },
  {
    countryIso: "SA",
    countryName: "Saudi Arabia",
    currency: "SAR",
    taxSystem: "vat",
    taxLabel: "VAT",
    taxIdLabel: "VAT No",
    invoiceTitle: "Simplified Tax Invoice",
    standardRate: 15,
    reducedRates: [0],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "ZATCA Fatoorah Phase 2",
    rtl: true,
  },
  {
    countryIso: "EU",
    countryName: "European Union (DE default)",
    currency: "EUR",
    taxSystem: "vat",
    taxLabel: "VAT",
    taxIdLabel: "VAT ID",
    invoiceTitle: "VAT Invoice",
    standardRate: 19,
    reducedRates: [0, 7],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "Peppol BIS 3.0",
  },
  {
    countryIso: "FR",
    countryName: "France",
    currency: "EUR",
    taxSystem: "vat",
    taxLabel: "TVA",
    taxIdLabel: "SIRET / TVA",
    invoiceTitle: "Facture",
    standardRate: 20,
    reducedRates: [0, 5.5, 10],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "Chorus Pro / Factur-X",
  },
  {
    countryIso: "AU",
    countryName: "Australia",
    currency: "AUD",
    taxSystem: "gst",
    taxLabel: "GST",
    taxIdLabel: "ABN",
    invoiceTitle: "Tax Invoice",
    standardRate: 10,
    reducedRates: [0],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "Peppol A-NZ",
  },
  {
    countryIso: "NZ",
    countryName: "New Zealand",
    currency: "NZD",
    taxSystem: "gst",
    taxLabel: "GST",
    taxIdLabel: "GST No",
    invoiceTitle: "Tax Invoice",
    standardRate: 15,
    reducedRates: [0],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "Peppol A-NZ",
  },
  {
    countryIso: "SG",
    countryName: "Singapore",
    currency: "SGD",
    taxSystem: "gst",
    taxLabel: "GST",
    taxIdLabel: "UEN / GST Reg",
    invoiceTitle: "Tax Invoice",
    standardRate: 9,
    reducedRates: [0],
    defaultInclusive: false,
    splitMode: "none",
    eInvoiceStandard: "InvoiceNow (Peppol)",
  },
  {
    countryIso: "CA",
    countryName: "Canada",
    currency: "CAD",
    taxSystem: "gst",
    taxLabel: "GST / HST",
    taxIdLabel: "BN / GST No",
    invoiceTitle: "Tax Invoice",
    standardRate: 13,
    reducedRates: [0, 5, 12, 15],
    defaultInclusive: false,
    splitMode: "canada_hst",
    eInvoiceStandard: "CRA GST/HST",
  },
  {
    countryIso: "JP",
    countryName: "Japan",
    currency: "JPY",
    taxSystem: "consumption_tax",
    taxLabel: "JCT",
    taxIdLabel: "Qualified Invoice ID",
    invoiceTitle: "Qualified Invoice",
    standardRate: 10,
    reducedRates: [0, 8],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "JP PINT (Peppol)",
  },
  {
    countryIso: "ZA",
    countryName: "South Africa",
    currency: "ZAR",
    taxSystem: "vat",
    taxLabel: "VAT",
    taxIdLabel: "VAT No",
    invoiceTitle: "Tax Invoice",
    standardRate: 15,
    reducedRates: [0],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "SARS Tax Invoice",
  },
  {
    countryIso: "MY",
    countryName: "Malaysia",
    currency: "MYR",
    taxSystem: "gst",
    taxLabel: "SST",
    taxIdLabel: "SST Reg No",
    invoiceTitle: "Tax Invoice",
    standardRate: 8,
    reducedRates: [0, 6],
    defaultInclusive: false,
    splitMode: "none",
    eInvoiceStandard: "MyInvois (LHDN)",
  },
  {
    countryIso: "BR",
    countryName: "Brazil",
    currency: "BRL",
    taxSystem: "vat",
    taxLabel: "ISS / ICMS",
    taxIdLabel: "CNPJ",
    invoiceTitle: "Nota Fiscal",
    standardRate: 17,
    reducedRates: [0, 5, 12],
    defaultInclusive: true,
    splitMode: "none",
    eInvoiceStandard: "NF-e / NFS-e",
  },
  {
    countryIso: "NONE",
    countryName: "Tax-Free / Custom",
    currency: "USD",
    taxSystem: "none",
    taxLabel: "Tax",
    taxIdLabel: "Tax ID",
    invoiceTitle: "Invoice",
    standardRate: 0,
    reducedRates: [0],
    defaultInclusive: false,
    splitMode: "none",
    eInvoiceStandard: "Standard Commercial Invoice",
  },
];

export function getTaxPreset(countryIso: string | null | undefined): TaxPreset {
  const iso = (countryIso ?? "IN").trim().toUpperCase();
  const alias = iso === "DE" ? "EU" : iso;
  return (
    GLOBAL_TAX_PRESETS.find((p) => p.countryIso === alias) ??
    GLOBAL_TAX_PRESETS[GLOBAL_TAX_PRESETS.length - 1]!
  );
}

export type TaxLine = { label: string; rate: number; amount: number };

export type GlobalTaxResult = {
  subtotal: number;
  taxAmount: number;
  total: number;
  effectiveRate: number;
  reverseCharge: boolean;
  lines: TaxLine[];
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Calculates subtotal, tax, and total for any country regime.
 * Supports tax-inclusive, tax-exclusive, interstate/GST split, Canada GST/PST split, and B2B reverse charge.
 */
export function calculateGlobalTax(input: {
  amount: number;
  rate: number;
  inclusive: boolean;
  preset: TaxPreset;
  interstate?: boolean;
  reverseCharge?: boolean;
}): GlobalTaxResult {
  const rawAmount = Math.max(0, Number.isFinite(input.amount) ? input.amount : 0);
  const rate =
    input.reverseCharge || input.preset.taxSystem === "none"
      ? 0
      : Math.max(0, Math.min(100, Number.isFinite(input.rate) ? input.rate : 0));

  let subtotal = rawAmount;
  let taxAmount = 0;
  let total = rawAmount;

  if (rate > 0) {
    if (input.inclusive) {
      subtotal = round2(rawAmount / (1 + rate / 100));
      taxAmount = round2(rawAmount - subtotal);
      total = round2(rawAmount);
    } else {
      subtotal = round2(rawAmount);
      taxAmount = round2(rawAmount * (rate / 100));
      total = round2(subtotal + taxAmount);
    }
  } else {
    subtotal = round2(rawAmount);
    total = round2(rawAmount);
  }

  const lines: TaxLine[] = [];
  if (input.reverseCharge) {
    lines.push({ label: `${input.preset.taxLabel} (Reverse charge)`, rate: 0, amount: 0 });
  } else if (taxAmount > 0) {
    if (input.preset.splitMode === "gst_in") {
      if (input.interstate) {
        lines.push({ label: "IGST", rate, amount: taxAmount });
      } else {
        const halfRate = round2(rate / 2);
        const cgst = round2(taxAmount / 2);
        const sgst = round2(taxAmount - cgst);
        lines.push({ label: "CGST", rate: halfRate, amount: cgst });
        lines.push({ label: "SGST", rate: halfRate, amount: sgst });
      }
    } else if (input.preset.splitMode === "canada_hst" && rate > 5) {
      const gstRate = 5;
      const pstRate = round2(rate - gstRate);
      const gst = round2(subtotal * (gstRate / 100));
      const pst = round2(taxAmount - gst);
      lines.push({ label: "GST", rate: gstRate, amount: gst });
      lines.push({ label: "PST / QST", rate: pstRate, amount: pst });
    } else {
      lines.push({ label: input.preset.taxLabel, rate, amount: taxAmount });
    }
  }

  return {
    subtotal,
    taxAmount,
    total,
    effectiveRate: rate,
    reverseCharge: Boolean(input.reverseCharge),
    lines,
  };
}

/** Reference FX rates relative to 1 USD (used for planning previews; live billing uses settled processor rates). */
export const REFERENCE_FX_PER_USD: Readonly<Record<string, number>> = {
  USD: 1,
  INR: 84.5,
  EUR: 0.92,
  GBP: 0.79,
  AED: 3.67,
  SAR: 3.75,
  AUD: 1.53,
  NZD: 1.68,
  SGD: 1.34,
  CAD: 1.39,
  JPY: 153.2,
  ZAR: 18.1,
  MYR: 4.44,
  BRL: 5.75,
};

export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: Readonly<Record<string, number>> = REFERENCE_FX_PER_USD,
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return round2(amount);
  const rFrom = rates[from];
  const rTo = rates[to];
  if (!rFrom || !rTo || rFrom <= 0) return round2(amount);
  return round2((amount / rFrom) * rTo);
}

export function formatGlobalMoney(amount: number, currency: string): string {
  return formatMoneyIntl(amount, currency);
}
