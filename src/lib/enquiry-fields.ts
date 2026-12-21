import type { Section, SectionItem } from "./landing";

export const ENQUIRY_FIELD_TYPES = [
  "text",
  "textarea",
  "phone",
  "email",
  "number",
  "date",
  "time",
  "select",
  "chips",
  "radio",
  "checkbox",
  "yes_no",
] as const;
export type EnquiryFieldType = (typeof ENQUIRY_FIELD_TYPES)[number];

export const ENQUIRY_FIELD_TYPE_LABELS: Record<EnquiryFieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  phone: "Phone number",
  email: "Email address",
  number: "Number",
  date: "Date picker",
  time: "Time picker",
  select: "Dropdown",
  chips: "Choice chips",
  radio: "Radio options",
  checkbox: "Multi-select checkboxes",
  yes_no: "Yes / No",
};

export const ENQUIRY_MAP_TARGETS = [
  "answer",
  "name",
  "phone",
  "email",
  "interest",
  "preferred_contact",
  "preferred_time",
  "message",
] as const;
export type EnquiryMapTarget = (typeof ENQUIRY_MAP_TARGETS)[number];

export const ENQUIRY_MAP_LABELS: Record<EnquiryMapTarget, string> = {
  answer: "Custom answer (CRM details)",
  name: "Lead Name",
  phone: "Lead Phone",
  email: "Lead Email",
  interest: "Service / Interest",
  preferred_contact: "Preferred Contact Method",
  preferred_time: "Preferred Date / Time",
  message: "Lead Message",
};

export type EnquiryField = {
  id: string;
  label: string;
  type: EnquiryFieldType;
  required: boolean;
  width: "full" | "half";
  placeholder: string;
  helpText: string;
  options: string[];
  mapTo: EnquiryMapTarget;
};

export function fieldUsesOptions(type: EnquiryFieldType): boolean {
  return type === "select" || type === "chips" || type === "radio" || type === "checkbox";
}

function makeFieldId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}

export function newEnquiryField(init: Partial<EnquiryField> = {}): EnquiryField {
  return {
    id: init.id || makeFieldId(),
    label: init.label ?? "New field",
    type: init.type ?? "text",
    required: init.required ?? false,
    width: init.width ?? "full",
    placeholder: init.placeholder ?? "",
    helpText: init.helpText ?? "",
    options: init.options ?? [],
    mapTo: init.mapTo ?? "answer",
  };
}

/** Encodes a custom enquiry field into SectionItem so zero DB schema migration is needed. */
export function encodeEnquiryField(field: EnquiryField): SectionItem {
  const meta = {
    id: field.id,
    t: field.type,
    r: field.required ? 1 : 0,
    w: field.width === "half" ? "h" : "f",
    p: field.placeholder.slice(0, 120),
    h: field.helpText.slice(0, 180),
    m: field.mapTo,
  };
  return {
    title: field.label.slice(0, 200),
    text: field.options
      .map((o) => o.trim())
      .filter(Boolean)
      .join("\n")
      .slice(0, 1500),
    extra: JSON.stringify(meta).slice(0, 500),
  };
}

/** Decodes a SectionItem back into a typed EnquiryField safely. */
export function decodeEnquiryField(item: SectionItem, index = 0): EnquiryField {
  let meta: {
    id?: string;
    t?: string;
    r?: number;
    w?: string;
    p?: string;
    h?: string;
    m?: string;
  } = {};
  if (item.extra.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(item.extra) as unknown;
      if (parsed && typeof parsed === "object") meta = parsed as typeof meta;
    } catch {
      meta = {};
    }
  }
  const type: EnquiryFieldType = (ENQUIRY_FIELD_TYPES as readonly string[]).includes(meta.t ?? "")
    ? (meta.t as EnquiryFieldType)
    : "text";
  const mapTo: EnquiryMapTarget = (ENQUIRY_MAP_TARGETS as readonly string[]).includes(meta.m ?? "")
    ? (meta.m as EnquiryMapTarget)
    : "answer";
  const options = item.text
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);
  return {
    id: meta.id || `f-${index}`,
    label: item.title || `Field ${index + 1}`,
    type,
    required: meta.r === 1,
    width: meta.w === "h" ? "half" : "full",
    placeholder: typeof meta.p === "string" ? meta.p : "",
    helpText: typeof meta.h === "string" ? meta.h : "",
    options,
    mapTo,
  };
}

/**
 * Resolves the active enquiry fields for a `lead_form` section.
 * - If custom fields are saved in `section.items`, uses those directly.
 * - Otherwise derives fields from legacy `section.settings` so existing pages keep working identically.
 */
export function resolveEnquiryFields(section: Section): EnquiryField[] {
  if (section.items.length > 0) {
    return section.items.map((item, idx) => decodeEnquiryField(item, idx));
  }
  const st = section.settings;
  const isNo = (k: string) => /^n/i.test(st[k] ?? "");
  const isYes = (k: string) => /^y/i.test(st[k] ?? "");
  const out: EnquiryField[] = [
    {
      id: "name",
      label: (st["nameLabel"] ?? "").trim() || "Name",
      type: "text",
      required: true,
      width: "full",
      placeholder: (st["namePlaceholder"] ?? "").trim(),
      helpText: "",
      options: [],
      mapTo: "name",
    },
    {
      id: "phone",
      label: (st["phoneLabel"] ?? "").trim() || "Phone",
      type: "phone",
      required: isYes("phoneRequired"),
      width: isNo("showEmail") ? "full" : "half",
      placeholder: "",
      helpText: "",
      options: [],
      mapTo: "phone",
    },
  ];
  if (!isNo("showEmail")) {
    out.push({
      id: "email",
      label: (st["emailLabel"] ?? "").trim() || "Email",
      type: "email",
      required: false,
      width: "half",
      placeholder: "",
      helpText: "",
      options: [],
      mapTo: "email",
    });
  }
  const interests = (st["interests"] ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (interests.length > 0) {
    out.push({
      id: "interest",
      label: (st["interestsLabel"] ?? "").trim() || "Interested in",
      type: "chips",
      required: false,
      width: "full",
      placeholder: "",
      helpText: "",
      options: interests,
      mapTo: "interest",
    });
  }
  if (isYes("askTime")) {
    out.push({
      id: "time",
      label: (st["timeLabel"] ?? "").trim() || "Preferred date / time",
      type: "text",
      required: false,
      width: isNo("askContact") ? "full" : "half",
      placeholder: "e.g. Saturday morning",
      helpText: "",
      options: [],
      mapTo: "preferred_time",
    });
  }
  if (!isNo("askContact")) {
    out.push({
      id: "contact",
      label: "Contact me by",
      type: "chips",
      required: false,
      width: isYes("askTime") ? "half" : "full",
      placeholder: "",
      helpText: "",
      options: ["Call", "WhatsApp", "Email"],
      mapTo: "preferred_contact",
    });
  }
  const q1 = (st["question"] ?? "").trim();
  if (q1) {
    out.push({
      id: "q1",
      label: q1,
      type: "text",
      required: isYes("questionRequired"),
      width: "full",
      placeholder: "",
      helpText: "",
      options: [],
      mapTo: "answer",
    });
  }
  const q2 = (st["question2"] ?? "").trim();
  if (q2) {
    out.push({
      id: "q2",
      label: q2,
      type: "text",
      required: false,
      width: "full",
      placeholder: "",
      helpText: "",
      options: [],
      mapTo: "answer",
    });
  }
  if (!isNo("showMessage")) {
    out.push({
      id: "message",
      label: (st["messageLabel"] ?? "").trim() || "Message (optional)",
      type: "textarea",
      required: false,
      width: "full",
      placeholder: "",
      helpText: "",
      options: [],
      mapTo: "message",
    });
  }
  return out;
}

export type MappedLeadPayload = {
  name: string;
  phone: string;
  email: string;
  interest: string;
  message: string;
  preferredContact: "" | "call" | "whatsapp" | "email";
  preferredTime: string;
  answer: string;
  question: string;
  answers: Record<string, string>;
  consent: true;
};

/** Maps dynamic form values cleanly into `submitLead` payload columns + `leads.answers` JSONB. */
export function buildLeadPayloadFromFields(
  fields: EnquiryField[],
  values: Record<string, string>,
): MappedLeadPayload {
  let name = "";
  let phone = "";
  let email = "";
  let interest = "";
  let preferredContact: "" | "call" | "whatsapp" | "email" = "";
  let preferredTime = "";
  let message = "";
  const extraAnswers: Record<string, string> = {};
  let firstQ = "";
  let firstA = "";

  for (const field of fields) {
    const raw = (values[field.id] ?? "").trim();
    if (!raw) continue;
    switch (field.mapTo) {
      case "name":
        name = name || raw;
        break;
      case "phone":
        phone = phone || raw;
        break;
      case "email":
        email = email || raw;
        break;
      case "interest":
        interest = interest ? `${interest}, ${raw}` : raw;
        break;
      case "preferred_time":
        preferredTime = preferredTime || raw;
        break;
      case "preferred_contact": {
        const lower = raw.toLowerCase();
        if (lower === "call" || lower === "whatsapp" || lower === "email") {
          preferredContact = lower;
        } else {
          extraAnswers[field.label.slice(0, 200)] = raw.slice(0, 500);
        }
        break;
      }
      case "message":
        message = message ? `${message}\n${raw}` : raw;
        break;
      case "answer":
      default: {
        const key = field.label.trim().slice(0, 200);
        if (key && key !== "__proto__" && key !== "constructor" && key !== "prototype") {
          extraAnswers[key] = raw.slice(0, 500);
          if (!firstQ) {
            firstQ = key;
            firstA = raw.slice(0, 500);
          }
        }
        break;
      }
    }
  }

  return {
    name: name.slice(0, 120),
    phone: phone.slice(0, 30),
    email: email.slice(0, 255),
    interest: interest.slice(0, 200),
    message: message.slice(0, 2000),
    preferredContact,
    preferredTime: preferredTime.slice(0, 80),
    answer: firstA,
    question: firstQ,
    answers: extraAnswers,
    consent: true,
  };
}

export const ENQUIRY_PRESETS: Record<string, { label: string; fields: () => EnquiryField[] }> = {
  general: {
    label: "General enquiry",
    fields: () => [
      newEnquiryField({ id: "name", label: "Full name", type: "text", required: true, width: "full", placeholder: "Your name", mapTo: "name" }),
      newEnquiryField({ id: "phone", label: "Phone number", type: "phone", required: true, width: "half", placeholder: "+91…", mapTo: "phone" }),
      newEnquiryField({ id: "email", label: "Email address", type: "email", required: false, width: "half", placeholder: "you@example.com", mapTo: "email" }),
      newEnquiryField({ id: "message", label: "How can we help?", type: "textarea", required: false, width: "full", mapTo: "message" }),
    ],
  },
  photography: {
    label: "Photography & Events",
    fields: () => [
      newEnquiryField({ id: "name", label: "Your name", type: "text", required: true, width: "half", mapTo: "name" }),
      newEnquiryField({ id: "phone", label: "WhatsApp / Phone", type: "phone", required: true, width: "half", mapTo: "phone" }),
      newEnquiryField({ id: "event_type", label: "Event type", type: "chips", required: true, width: "full", options: ["Wedding", "Pre-wedding", "Engagement", "Birthday", "Corporate"], mapTo: "interest" }),
      newEnquiryField({ id: "event_date", label: "Event date", type: "date", required: false, width: "half", mapTo: "preferred_time" }),
      newEnquiryField({ id: "city", label: "Event city / venue", type: "text", required: false, width: "half", mapTo: "answer" }),
      newEnquiryField({ id: "coverage", label: "Coverage needed", type: "checkbox", required: false, width: "full", options: ["Traditional Photography", "Candid Photography", "Traditional Video", "Cinematic Video", "Drone Coverage"], mapTo: "answer" }),
      newEnquiryField({ id: "budget", label: "Estimated budget", type: "select", required: false, width: "half", options: ["Under ₹25,000", "₹25,000 – ₹75,000", "₹75,000 – ₹1,50,000", "₹1,50,000+"], mapTo: "answer" }),
      newEnquiryField({ id: "notes", label: "Additional details", type: "textarea", required: false, width: "full", mapTo: "message" }),
    ],
  },
  restaurant: {
    label: "Restaurant / Catering",
    fields: () => [
      newEnquiryField({ id: "name", label: "Full name", type: "text", required: true, width: "half", mapTo: "name" }),
      newEnquiryField({ id: "phone", label: "Phone number", type: "phone", required: true, width: "half", mapTo: "phone" }),
      newEnquiryField({ id: "request", label: "Enquiry type", type: "chips", required: true, width: "full", options: ["Table Reservation", "Bulk Catering", "Private Party", "Corporate Lunch"], mapTo: "interest" }),
      newEnquiryField({ id: "date", label: "Preferred date", type: "date", required: false, width: "half", mapTo: "preferred_time" }),
      newEnquiryField({ id: "guests", label: "Number of guests", type: "number", required: false, width: "half", placeholder: "e.g. 50", mapTo: "answer" }),
      newEnquiryField({ id: "veg", label: "Veg only?", type: "yes_no", required: false, width: "half", mapTo: "answer" }),
      newEnquiryField({ id: "notes", label: "Menu preferences / notes", type: "textarea", required: false, width: "full", mapTo: "message" }),
    ],
  },
  salon: {
    label: "Salon & Spa",
    fields: () => [
      newEnquiryField({ id: "name", label: "Your name", type: "text", required: true, width: "half", mapTo: "name" }),
      newEnquiryField({ id: "phone", label: "Mobile number", type: "phone", required: true, width: "half", mapTo: "phone" }),
      newEnquiryField({ id: "service", label: "Services", type: "checkbox", required: true, width: "full", options: ["Haircut & Styling", "Bridal Makeup", "Facial / Skin", "Spa Therapy", "Manicure / Pedicure"], mapTo: "interest" }),
      newEnquiryField({ id: "date", label: "Preferred date", type: "date", required: false, width: "half", mapTo: "preferred_time" }),
      newEnquiryField({ id: "time", label: "Preferred time", type: "time", required: false, width: "half", mapTo: "answer" }),
      newEnquiryField({ id: "notes", label: "Stylist or notes", type: "textarea", required: false, width: "full", mapTo: "message" }),
    ],
  },
  clinic: {
    label: "Clinic & Consultation",
    fields: () => [
      newEnquiryField({ id: "name", label: "Patient name", type: "text", required: true, width: "half", mapTo: "name" }),
      newEnquiryField({ id: "phone", label: "Mobile number", type: "phone", required: true, width: "half", mapTo: "phone" }),
      newEnquiryField({ id: "dept", label: "Department / Consultation", type: "select", required: false, width: "half", options: ["General Checkup", "Dental", "Dermatology", "Pediatrics", "Follow-up"], mapTo: "interest" }),
      newEnquiryField({ id: "date", label: "Preferred date", type: "date", required: false, width: "half", mapTo: "preferred_time" }),
      newEnquiryField({ id: "first_visit", label: "First visit?", type: "yes_no", required: false, width: "half", mapTo: "answer" }),
      newEnquiryField({ id: "contact_by", label: "Preferred contact", type: "radio", required: false, width: "half", options: ["Call", "WhatsApp", "Email"], mapTo: "preferred_contact" }),
      newEnquiryField({ id: "notes", label: "Symptoms / reason for visit", type: "textarea", required: false, width: "full", mapTo: "message" }),
    ],
  },
};
