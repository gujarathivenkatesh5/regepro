// Pure rules, playbooks, embed widget generators, and double-entry accounting exporters
// for the Worldwide All-in-One Business OS. Tests: src/test/worldwide-os-rules.test.ts.

export type OmniChannel =
  "whatsapp" | "sms" | "email" | "instagram" | "facebook" | "webchat" | "review";

export const OMNI_CHANNELS: readonly { id: OmniChannel; label: string }[] = [
  { id: "whatsapp", label: "WhatsApp" },
  { id: "sms", label: "SMS" },
  { id: "email", label: "Email" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "webchat", label: "Web Chat" },
  { id: "review", label: "Review" },
];

export const CANNED_REPLIES: readonly { label: string; text: string }[] = [
  {
    label: "Greeting",
    text: "Hi! Thanks for reaching out. How can we help you today?",
  },
  {
    label: "Booking link",
    text: "You can pick a convenient time slot directly on our online booking page. Let us know if you need help!",
  },
  {
    label: "Review thank-you",
    text: "Thank you so much for your kind feedback! We look forward to welcoming you back soon.",
  },
  {
    label: "Payment reminder",
    text: "Friendly reminder: your invoice is ready for payment. Please let us know if you need any assistance.",
  },
];

export type BillingCadence = "weekly" | "monthly" | "quarterly" | "yearly";

export function nextBillingDate(fromIsoDate: string, cadence: BillingCadence): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(fromIsoDate)
    ? new Date(`${fromIsoDate}T00:00:00Z`)
    : new Date();
  if (cadence === "weekly") base.setUTCDate(base.getUTCDate() + 7);
  else if (cadence === "monthly") base.setUTCMonth(base.getUTCMonth() + 1);
  else if (cadence === "quarterly") base.setUTCMonth(base.getUTCMonth() + 3);
  else base.setUTCFullYear(base.getUTCFullYear() + 1);
  return base.toISOString().slice(0, 10);
}

export type PlaybookSeed = {
  playbook_key: string;
  title: string;
  trigger_event: string;
  channel: "whatsapp" | "sms" | "email" | "push" | "internal";
  delay_minutes: number;
  template_body: string;
};

export const DEFAULT_AUTOMATION_PLAYBOOKS: readonly PlaybookSeed[] = [
  {
    playbook_key: "missed_call_text_back",
    title: "Missed-Call Text-Back",
    trigger_event: "call.missed",
    channel: "sms",
    delay_minutes: 1,
    template_body:
      "Sorry we missed your call at {{business}}! Reply here or book online: {{booking_url}}",
  },
  {
    playbook_key: "post_visit_review_bonus",
    title: "Post-Visit Review + Loyalty Bonus",
    trigger_event: "visit.completed",
    channel: "whatsapp",
    delay_minutes: 120,
    template_body:
      "Thanks for visiting {{business}}! Share your feedback in 30 seconds: {{review_url}}",
  },
  {
    playbook_key: "no_show_recovery",
    title: "Appointment No-Show Recovery",
    trigger_event: "booking.no_show",
    channel: "whatsapp",
    delay_minutes: 30,
    template_body:
      "We missed you today at {{business}}. Want to rebook a new slot? {{booking_url}}",
  },
  {
    playbook_key: "winback_60_days",
    title: "60-Day Inactive Customer Win-Back",
    trigger_event: "customer.inactive_60d",
    channel: "email",
    delay_minutes: 0,
    template_body:
      "We miss you at {{business}}! Come back this week and check your latest loyalty perks.",
  },
  {
    playbook_key: "invoice_overdue_dunning",
    title: "Overdue Invoice Dunning Reminder",
    trigger_event: "invoice.overdue",
    channel: "email",
    delay_minutes: 1440,
    template_body:
      "Friendly reminder that your invoice from {{business}} is past due. Please complete payment at your earliest convenience.",
  },
  {
    playbook_key: "birthday_vip_offer",
    title: "Birthday & Anniversary Greeting",
    trigger_event: "customer.birthday",
    channel: "whatsapp",
    delay_minutes: 0,
    template_body:
      "Happy Birthday from all of us at {{business}}! Visit us this week to celebrate.",
  },
];

export type WidgetSpec = {
  id: string;
  title: string;
  description: string;
  path: string;
  snippet: string;
};

export function buildEmbedWidgets(origin: string, businessId: string): WidgetSpec[] {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const safeId = encodeURIComponent(businessId);
  return [
    {
      id: "review_wall",
      title: "Live Review Collection Widget",
      description:
        "Embed your review collector right inside any website (WordPress, Shopify, Webflow, Wix).",
      path: `/r/${safeId}`,
      snippet: `<iframe src="${cleanOrigin}/r/${safeId}" title="Leave a review" style="width:100%;max-width:520px;height:680px;border:0;border-radius:16px;" loading="lazy"></iframe>`,
    },
    {
      id: "online_booking",
      title: "Online Booking Widget",
      description: "Let website visitors book appointments without leaving your site.",
      path: `/book/${safeId}`,
      snippet: `<iframe src="${cleanOrigin}/book/${safeId}" title="Book online" style="width:100%;max-width:640px;height:720px;border:0;border-radius:16px;" loading="lazy"></iframe>`,
    },
    {
      id: "digital_shop",
      title: "Online Store & Menu Widget",
      description: "Embed your product catalogue or restaurant ordering page.",
      path: `/shop/${safeId}`,
      snippet: `<iframe src="${cleanOrigin}/shop/${safeId}" title="Online store" style="width:100%;height:760px;border:0;border-radius:16px;" loading="lazy"></iframe>`,
    },
    {
      id: "live_queue",
      title: "Live Walk-In Queue Badge",
      description: "Show real-time queue wait times on your homepage or lobby screen.",
      path: `/queue/${safeId}`,
      snippet: `<iframe src="${cleanOrigin}/queue/${safeId}" title="Live queue" style="width:100%;max-width:480px;height:520px;border:0;border-radius:16px;" loading="lazy"></iframe>`,
    },
    {
      id: "loyalty_card",
      title: "Floating Action Button (HTML)",
      description:
        "Lightweight floating button linking straight to your booking, menu, or review page.",
      path: `/card/${safeId}`,
      snippet: `<a href="${cleanOrigin}/card/${safeId}" target="_blank" rel="noopener" style="position:fixed;right:20px;bottom:20px;padding:12px 18px;border-radius:999px;background:#0f172a;color:#fff;font:600 14px system-ui,sans-serif;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.2);z-index:9999;">Reviews &amp; Rewards</a>`,
    },
  ];
}

export type JournalInvoice = {
  number: string;
  issue_date: string;
  customer_name: string;
  subtotal: number;
  discount?: number;
  tax_total: number;
  total: number;
  currency: string;
  status: string;
};

export type JournalExpense = {
  expense_date?: string;
  created_at?: string;
  category: string;
  description?: string;
  amount: number;
};

const csvEsc = (v: unknown) => {
  const s = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

const xmlEsc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function buildAccountingCsv(
  format: "generic" | "quickbooks" | "xero",
  invoices: JournalInvoice[],
  expenses: JournalExpense[],
): string {
  if (format === "quickbooks") {
    const header = [
      "*JournalNo",
      "*JournalDate",
      "*AccountName",
      "Debits",
      "Credits",
      "Description",
      "Name",
    ];
    const rows = [
      ...invoices.flatMap((inv) => {
        const discount = Math.max(0, Number(inv.discount ?? 0));
        return [
          [
            inv.number,
            inv.issue_date,
            "Accounts Receivable",
            inv.total,
            0,
            `Invoice ${inv.number}`,
            inv.customer_name,
          ],
          ...(discount > 0
            ? [
                [
                  inv.number,
                  inv.issue_date,
                  "Discounts Allowed",
                  discount,
                  0,
                  `Discount ${inv.number}`,
                  inv.customer_name,
                ],
              ]
            : []),
          [
            inv.number,
            inv.issue_date,
            "Sales Revenue",
            0,
            inv.subtotal,
            `Invoice ${inv.number}`,
            inv.customer_name,
          ],
          ...(inv.tax_total > 0
            ? [
                [
                  inv.number,
                  inv.issue_date,
                  "Tax Payable",
                  0,
                  inv.tax_total,
                  `Tax ${inv.number}`,
                  inv.customer_name,
                ],
              ]
            : []),
        ];
      }),
      ...expenses.flatMap((exp, i) => {
        const d = exp.expense_date ?? (exp.created_at ?? "").slice(0, 10);
        return [
          [
            `EXP-${i + 1}`,
            d,
            `Expense: ${exp.category}`,
            exp.amount,
            0,
            exp.description ?? exp.category,
            "",
          ],
          [`EXP-${i + 1}`, d, "Cash / Bank", 0, exp.amount, exp.description ?? exp.category, ""],
        ];
      }),
    ];
    return [header, ...rows].map((r) => r.map(csvEsc).join(",")).join("\n");
  }

  if (format === "xero") {
    const header = [
      "*Narration",
      "*Date",
      "*Description",
      "*AccountCode",
      "*TaxType",
      "*Debit",
      "*Credit",
    ];
    const rows = [
      ...invoices.flatMap((inv) => {
        const discount = Math.max(0, Number(inv.discount ?? 0));
        return [
          [`Invoice ${inv.number}`, inv.issue_date, inv.customer_name, "610", "NONE", inv.total, 0],
          ...(discount > 0
            ? [[`Discount ${inv.number}`, inv.issue_date, inv.customer_name, "200", "NONE", discount, 0]]
            : []),
          [
            `Invoice ${inv.number}`,
            inv.issue_date,
            inv.customer_name,
            "200",
            "OUTPUT",
            0,
            inv.subtotal,
          ],
          ...(inv.tax_total > 0
            ? [
                [
                  `Tax ${inv.number}`,
                  inv.issue_date,
                  inv.customer_name,
                  "820",
                  "NONE",
                  0,
                  inv.tax_total,
                ],
              ]
            : []),
        ];
      }),
      ...expenses.flatMap((exp) => {
        const d = exp.expense_date ?? (exp.created_at ?? "").slice(0, 10);
        return [
          [
            `Expense ${exp.category}`,
            d,
            exp.description ?? exp.category,
            "400",
            "NONE",
            exp.amount,
            0,
          ],
          [
            `Expense ${exp.category}`,
            d,
            exp.description ?? exp.category,
            "090",
            "NONE",
            0,
            exp.amount,
          ],
        ];
      }),
    ];
    return [header, ...rows].map((r) => r.map(csvEsc).join(",")).join("\n");
  }

  const header = ["Date", "Ref", "Type", "Party", "Account", "Debit", "Credit", "Currency"];
  const rows = [
    ...invoices.flatMap((inv) => {
      const discount = Math.max(0, Number(inv.discount ?? 0));
      return [
        [
          inv.issue_date,
          inv.number,
          "Invoice",
          inv.customer_name,
          "Accounts Receivable",
          inv.total,
          0,
          inv.currency,
        ],
        ...(discount > 0
          ? [
              [
                inv.issue_date,
                inv.number,
                "Invoice",
                inv.customer_name,
                "Discounts Allowed",
                discount,
                0,
                inv.currency,
              ],
            ]
          : []),
        [
          inv.issue_date,
          inv.number,
          "Invoice",
          inv.customer_name,
          "Revenue",
          0,
          inv.subtotal,
          inv.currency,
        ],
        ...(inv.tax_total > 0
          ? [
              [
                inv.issue_date,
                inv.number,
                "Invoice",
                inv.customer_name,
                "Tax Payable",
                0,
                inv.tax_total,
                inv.currency,
              ],
            ]
          : []),
      ];
    }),
    ...expenses.flatMap((exp, i) => {
      const d = exp.expense_date ?? (exp.created_at ?? "").slice(0, 10);
      return [
        [
          d,
          `EXP-${i + 1}`,
          "Expense",
          exp.description ?? exp.category,
          `Expense:${exp.category}`,
          exp.amount,
          0,
          "",
        ],
        [
          d,
          `EXP-${i + 1}`,
          "Expense",
          exp.description ?? exp.category,
          "Cash/Bank",
          0,
          exp.amount,
          "",
        ],
      ];
    }),
  ];
  return [header, ...rows].map((r) => r.map(csvEsc).join(",")).join("\n");
}

export function buildTallyXml(businessName: string, invoices: JournalInvoice[]): string {
  const vouchers = invoices
    .map((inv) => {
      const discount = Math.max(0, Number(inv.discount ?? 0));
      return `
    <TALLYMESSAGE>
      <VOUCHER VCHTYPE="Sales" ACTION="Create">
        <DATE>${xmlEsc(inv.issue_date.replace(/-/g, ""))}</DATE>
        <VOUCHERNUMBER>${xmlEsc(inv.number)}</VOUCHERNUMBER>
        <PARTYLEDGERNAME>${xmlEsc(inv.customer_name || "Cash Customer")}</PARTYLEDGERNAME>
        <NARRATION>${xmlEsc(`ReviewGeniePro Invoice ${inv.number}`)}</NARRATION>
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${xmlEsc(inv.customer_name || "Cash Customer")}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
          <AMOUNT>-${Number(inv.total || 0).toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>${
          discount > 0
            ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>Discounts Allowed</LEDGERNAME>
          <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
          <AMOUNT>-${discount.toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>`
            : ""
        }
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>Sales Account</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${Number(inv.subtotal || 0).toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>${
          inv.tax_total > 0
            ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>Output Tax</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${Number(inv.tax_total).toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>`
            : ""
        }
      </VOUCHER>
    </TALLYMESSAGE>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(businessName)}</SVCURRENTCOMPANY></STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>${vouchers}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
