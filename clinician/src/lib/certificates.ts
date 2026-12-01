import { z } from "zod";

// GoHealth's own certificate forms. One A4 layout (in PDF points, origin top left) drives both the
// fill-in sheet in the portal and the generated PDF, so what the clinician types is what the patient gets.
// Official agency forms (Försäkringskassan, Transportstyrelsen) are deliberately not recreated here.
export const page = { width: 595, height: 842, margin: 48, fieldsTop: 208, fieldsBottom: 612 } as const;
export const signatureArea = { x: 298, y: 676, width: 249, height: 70 } as const;
export const placeArea = { x: 48, y: 688, width: 220, height: 22 } as const;
/** Pixel size of the signature canvas: the same proportions as the box in the document. */
export const signaturePixels = { width: 640, height: 180 } as const;
export const textStyle = { size: 10, lineHeight: 13, padding: 5 } as const;

type FieldSpec = {
  key: string;
  label: string;
  type: "text" | "date" | "time" | "choice" | "textarea";
  required?: boolean;
  half?: boolean;
  /** Visible lines of a textarea. */
  lines?: number;
  options?: readonly string[];
};
export type Template = {
  id: string;
  name: string;
  description: string;
  title: string;
  intro: string;
  statement: string;
  roles: readonly ("doctor" | "nurse")[];
  fields: readonly FieldSpec[];
  /** Pairs of date or time fields where the second may not be before the first. */
  order?: readonly (readonly [string, string])[];
};

const honest = "Jag intygar att uppgifterna i detta intyg stämmer och bygger på de underlag som anges ovan.";

export const templates: readonly Template[] = [
  {
    id: "sjukintyg",
    name: "Läkarintyg vid sjukdom",
    description: "Nedsatt arbetsförmåga under en period, till arbetsgivare eller skola.",
    title: "Läkarintyg vid sjukdom",
    intro: "Intyg om nedsatt arbets- eller studieförmåga på grund av sjukdom.",
    statement: honest,
    roles: ["doctor"],
    order: [["from", "to"]],
    fields: [
      { key: "from", label: "Nedsatt förmåga från och med", type: "date", required: true, half: true },
      { key: "to", label: "Till och med", type: "date", required: true, half: true },
      { key: "extent", label: "Omfattning", type: "choice", required: true, options: ["25 %", "50 %", "75 %", "100 %"] },
      { key: "basis", label: "Underlag för bedömningen", type: "choice", required: true, options: ["Besök", "Videobesök", "Telefonkontakt", "Journal"] },
      { key: "diagnosis", label: "Diagnos (fylls i endast om patienten samtycker)", type: "text" },
      { key: "impairment", label: "Funktionsnedsättning och hur den påverkar förmågan", type: "textarea", required: true, lines: 8 },
      { key: "comment", label: "Övriga upplysningar", type: "textarea", lines: 3 },
    ],
  },
  {
    id: "friskintyg",
    name: "Friskintyg",
    description: "Hälsotillstånd inför arbete, träning, tävling eller studier.",
    title: "Friskintyg",
    intro: "Intyg om hälsotillstånd för angivet ändamål.",
    statement: honest,
    roles: ["doctor"],
    order: [["examined", "validTo"]],
    fields: [
      { key: "purpose", label: "Intyget avser", type: "text", required: true },
      { key: "examined", label: "Undersökningsdatum", type: "date", required: true, half: true },
      { key: "validTo", label: "Giltigt till och med", type: "date", half: true },
      { key: "assessment", label: "Bedömning", type: "textarea", required: true, lines: 14 },
      { key: "comment", label: "Övriga upplysningar", type: "textarea", lines: 4 },
    ],
  },
  {
    id: "narvaro",
    name: "Intyg om vårdbesök",
    description: "Bekräftar tid för besök, till arbetsgivare eller skola.",
    title: "Intyg om vårdbesök",
    intro: "Härmed intygas att patienten har haft ett vårdbesök enligt nedan.",
    statement: "Intyget bekräftar endast besöket och innehåller ingen medicinsk bedömning.",
    roles: ["doctor", "nurse"],
    order: [["start", "end"]],
    fields: [
      { key: "date", label: "Datum för besöket", type: "date", required: true },
      { key: "start", label: "Från klockan", type: "time", required: true, half: true },
      { key: "end", label: "Till klockan", type: "time", required: true, half: true },
      { key: "visit", label: "Typ av besök", type: "choice", required: true, options: ["Mottagning", "Videobesök", "Telefonbesök", "Provtagning"] },
      { key: "comment", label: "Övriga upplysningar", type: "textarea", lines: 6 },
    ],
  },
  {
    id: "reseintyg",
    name: "Reseintyg för läkemedel",
    description: "Läkemedel och hjälpmedel som patienten behöver ha med sig på resa.",
    title: "Reseintyg för läkemedel / Medical travel certificate",
    intro: "Patienten behöver medföra nedanstående för eget bruk. The patient needs to carry the items below for personal use.",
    statement: "Jag intygar att uppgifterna stämmer. I certify that the information above is correct.",
    roles: ["doctor"],
    order: [["from", "to"]],
    fields: [
      { key: "from", label: "Resan från / Travel from", type: "date", required: true, half: true },
      { key: "to", label: "Till / Until", type: "date", required: true, half: true },
      { key: "destination", label: "Resmål / Destination", type: "text", required: true },
      { key: "medicines", label: "Läkemedel, styrka, dosering och mängd / Medication, strength, dose and quantity", type: "textarea", required: true, lines: 12 },
      { key: "comment", label: "Övriga upplysningar / Other information", type: "textarea", lines: 4 },
    ],
  },
  {
    id: "fritt",
    name: "Fritt intyg",
    description: "Egen rubrik och text när inget av de andra passar.",
    title: "Intyg",
    intro: "Intyg utfärdat på patientens begäran.",
    statement: honest,
    roles: ["doctor"],
    fields: [
      { key: "subject", label: "Intyget avser", type: "text", required: true },
      { key: "body", label: "Intygets text", type: "textarea", required: true, lines: 22 },
    ],
  },
];

export const templateById = (id: string) => templates.find((t) => t.id === id);

export type Box = FieldSpec & { x: number; y: number; width: number; height: number };
/** y is the top of the label; the input box starts labelHeight below it. */
export const labelHeight = 13;
export function layout(template: Template): Box[] {
  const full = page.width - page.margin * 2, gap = 12;
  let y: number = page.fieldsTop, left = true;
  return template.fields.map((field) => {
    const height = field.type === "textarea" ? (field.lines ?? 4) * textStyle.lineHeight + textStyle.padding * 2 : 22;
    const width = field.half ? (full - gap) / 2 : full;
    const x = field.half && !left ? page.margin + width + gap : page.margin;
    const box = { ...field, x, y, width, height };
    if (field.half && left) left = false;
    else {
      left = true;
      y += labelHeight + height + 9;
    }
    return box;
  });
}

export type Values = Record<string, string>;
export class CertificateError extends Error {}

const date = /^\d{4}-\d{2}-\d{2}$/, time = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Throws a Swedish, actionable message. Returns only the template's own fields, trimmed. */
export function checkCertificate(template: Template, values: Values, place: string): Values {
  const clean: Values = {};
  for (const field of template.fields) {
    const value = (values[field.key] ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim();
    if (!value) {
      if (field.required) throw new CertificateError(`Fyll i fältet "${field.label}".`);
      continue;
    }
    if (
      (field.type === "date" && !(date.test(value) && !Number.isNaN(Date.parse(value)))) ||
      (field.type === "time" && !time.test(value)) ||
      (field.type === "choice" && !field.options?.includes(value)) ||
      (field.type !== "textarea" && value.includes("\n"))
    )
      throw new CertificateError(`Kontrollera fältet "${field.label}".`);
    clean[field.key] = value;
  }
  for (const [first, second] of template.order ?? []) {
    if (clean[first] && clean[second] && clean[second] < clean[first]) {
      const name = (key: string) => template.fields.find((f) => f.key === key)!.label;
      throw new CertificateError(`"${name(second)}" kan inte vara före "${name(first)}".`);
    }
  }
  if (!place.trim()) throw new CertificateError("Fyll i ort för signeringen.");
  return clean;
}

export const emailSchema = z.email().max(254);
export const signatureSchema = z.string().max(90000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/);

export const todayInStockholm = (now = new Date()) => now.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
export const certificateFileName = (template: Template, issued: string) => `${template.id}-${issued}.pdf`;

export type CertificateItem = {
  id: string;
  template: string;
  title: string;
  recipient: string;
  status: "sending" | "sent" | "failed";
  signedBy: string;
  createdAt: string;
  sentAt: string | null;
};
export type CertificateContext = {
  patient: { name: string; identity: string; verified: boolean };
  signer: { name: string; role: string };
  clinic: string;
  email: string | null;
  items: CertificateItem[];
};
