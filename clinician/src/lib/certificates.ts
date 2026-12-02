import { z } from "zod";

// The certificate forms. The documents themselves are the PDF files in public/certificates/<id>.pdf: their fields give
// names and positions, and this file says what each field means. The portal shows the very same pages to fill in.
// Official agency forms (Försäkringskassan, Transportstyrelsen) are deliberately not recreated here.

/** Filled in by the system from the signed-in session and the patient, never from the browser. */
export type Auto = "patient" | "identity" | "patientLine" | "signer" | "issued";
/** Suggested when the form opens; the clinician may change it. */
export type Prefill = "role" | "clinic" | "phone" | "email" | "patientContact";
export type FieldSpec = {
  /** The field's name in the PDF. */
  key: string;
  label: string;
  type?: "date" | "time" | "choice";
  required?: boolean;
  options?: readonly string[];
  auto?: Auto;
  prefill?: Prefill;
  /** Name under which an issuer detail is remembered in this browser for the next certificate. Never patient data. */
  remember?: "title" | "competence" | "legal" | "unit" | "phone" | "email" | "place";
};
export type Template = {
  id: string;
  name: string;
  description: string;
  roles: readonly ("doctor" | "nurse")[];
  fields: readonly FieldSpec[];
  /** Pairs of date or time fields where the second may not be before the first. */
  order?: readonly (readonly [string, string])[];
  /** Fields that belong together: all or none. */
  together?: readonly (readonly string[])[];
};

const patient: readonly FieldSpec[] = [
  { key: "patient", label: "Patientens namn", auto: "patient" },
  { key: "pnr", label: "Personnummer", auto: "identity" },
];
const issuer: readonly FieldSpec[] = [
  { key: "issuer", label: "Utfärdarens namn", auto: "signer" },
  { key: "title", label: "Befattning / kompetens", required: true, prefill: "role", remember: "title" },
  { key: "provider", label: "Vårdgivare / vårdenhet / adress", required: true, prefill: "clinic", remember: "unit" },
  { key: "phone", label: "Telefon", prefill: "phone", remember: "phone" },
  { key: "email", label: "E-post", prefill: "email", remember: "email" },
  { key: "date", label: "Utfärdandedatum", auto: "issued" },
  { key: "place", label: "Ort", required: true, remember: "place" },
];
const degrees = ["25", "50", "75", "100"] as const;

export const templates: readonly Template[] = [
  {
    id: "sjukintyg",
    name: "Läkarintyg till arbetsgivare",
    description: "Underlag för bedömning av arbetsförmåga vid sjukdom.",
    roles: ["doctor"],
    order: [["from0", "to0"], ["from1", "to1"]],
    together: [["grade1", "from1", "to1"]],
    fields: [
      ...patient,
      { key: "work", label: "Yrke och huvudsakliga arbetsuppgifter", required: true },
      { key: "basis", label: "Bedömningsunderlag", required: true },
      { key: "function", label: "Funktionsnedsättning", required: true },
      { key: "activity", label: "Aktivitetsbegränsning", required: true },
      { key: "diagnosis", label: "Diagnos / ICD-10-SE" },
      { key: "grade0", label: "Grad (%)", type: "choice", options: degrees, required: true },
      { key: "from0", label: "Från", type: "date", required: true },
      { key: "to0", label: "Till", type: "date", required: true },
      { key: "grade1", label: "Grad (%), andra perioden", type: "choice", options: degrees },
      { key: "from1", label: "Från, andra perioden", type: "date" },
      { key: "to1", label: "Till, andra perioden", type: "date" },
      { key: "patient2", label: "Patientens namn / personnummer", auto: "patientLine" },
      { key: "treatment", label: "Pågående eller planerade åtgärder" },
      { key: "adjust", label: "Möjliga arbetsanpassningar" },
      { key: "prognosis", label: "Prognos för återgång i arbete" },
      { key: "doctor", label: "Läkarens namn", auto: "signer" },
      { key: "title", label: "Befattning / kompetens", required: true, prefill: "role", remember: "title" },
      { key: "provider", label: "Vårdgivarens juridiska namn / organisationsnummer", remember: "legal" },
      { key: "unit", label: "Vårdenhet / adress", required: true, prefill: "clinic", remember: "unit" },
      { key: "phone", label: "Telefon", prefill: "phone", remember: "phone" },
      { key: "email", label: "Kontaktuppgift / e-post", prefill: "email", remember: "email" },
      { key: "date", label: "Utfärdandedatum", auto: "issued" },
      { key: "place", label: "Ort", required: true, remember: "place" },
    ],
  },
  {
    id: "utlatande",
    name: "Läkarutlåtande",
    description: "Utförligt medicinskt utlåtande till myndighet, försäkringsbolag eller ombud.",
    roles: ["doctor"],
    fields: [
      { key: "patient_namn", label: "Patientens namn", auto: "patient" },
      { key: "personnummer", label: "Personnummer", auto: "identity" },
      { key: "identitet_styrkt", label: "Identitet styrkt genom", required: true },
      { key: "patient_adress_kontakt", label: "Adress / kontaktuppgifter", prefill: "patientContact" },
      { key: "mottagare", label: "Mottagare", required: true },
      { key: "mottagare_kontakt", label: "Mottagarens kontaktuppgifter" },
      { key: "andamal", label: "Utlåtandets ändamål", required: true },
      { key: "rattsligt_sammanhang", label: "Rättsligt sammanhang" },
      { key: "undersokningsdatum", label: "Undersöknings- / kontaktdatum", type: "date", required: true },
      { key: "kontaktsatt", label: "Kontaktsätt", required: true },
      { key: "underlagsdatum", label: "Datum för övrigt underlag", type: "date" },
      { key: "underlag", label: "Undersökningar, journalhandlingar och andra underlag", required: true },
      { key: "anamnes_patientuppgifter", label: "Anamnes och sjukdomsförlopp" },
      { key: "diagnos_1", label: "Diagnos 1" },
      { key: "icd10_1", label: "ICD-10-SE 1" },
      { key: "diagnos_2", label: "Diagnos 2" },
      { key: "icd10_2", label: "ICD-10-SE 2" },
      { key: "diagnos_3", label: "Diagnos 3" },
      { key: "icd10_3", label: "ICD-10-SE 3" },
      { key: "status_egna_fynd", label: "Kliniskt status och egna undersökningsfynd" },
      { key: "utredning_resultat", label: "Genomförd utredning och objektiva resultat" },
      { key: "funktionsnedsattning", label: "Funktionsnedsättning" },
      { key: "aktivitetsbegransning", label: "Aktivitetsbegränsning" },
      { key: "behandling", label: "Behandling / rehabilitering" },
      { key: "prognos", label: "Prognos" },
      { key: "rekommendationer", label: "Medicinska rekommendationer" },
      { key: "sammanfattande_bedomning", label: "Sammanfattande bedömning", required: true },
      { key: "utfordare_namn", label: "Utfärdarens namn", auto: "signer" },
      { key: "befattning", label: "Befattning", required: true, prefill: "role", remember: "title" },
      { key: "kompetens", label: "Specialistkompetens", remember: "competence" },
      { key: "vardgivare_enhet_adress", label: "Vårdgivare / vårdenhet / adress", required: true, prefill: "clinic", remember: "unit" },
      { key: "utfordare_telefon", label: "Telefon", prefill: "phone", remember: "phone" },
      { key: "utfordare_epost", label: "E-post", prefill: "email", remember: "email" },
      { key: "utfardandedatum", label: "Utfärdandedatum", auto: "issued" },
      { key: "ort", label: "Ort", required: true, remember: "place" },
    ],
  },
  {
    id: "friskintyg",
    name: "Friskintyg",
    description: "Hälsotillstånd inför arbete, träning, tävling eller studier.",
    roles: ["doctor"],
    order: [["examined", "validTo"]],
    fields: [
      ...patient,
      { key: "purpose", label: "Intyget avser", required: true },
      { key: "examined", label: "Undersökningsdatum", type: "date", required: true },
      { key: "validTo", label: "Giltigt till och med", type: "date" },
      { key: "assessment", label: "Bedömning av hälsotillståndet", required: true },
      { key: "comment", label: "Övriga upplysningar" },
      ...issuer,
    ],
  },
  {
    id: "narvaro",
    name: "Intyg om vårdbesök",
    description: "Bekräftar tid för besök, till arbetsgivare eller skola.",
    roles: ["doctor", "nurse"],
    order: [["start", "end"]],
    fields: [
      ...patient,
      { key: "day", label: "Datum för besöket", type: "date", required: true },
      { key: "start", label: "Från klockan", type: "time", required: true },
      { key: "end", label: "Till klockan", type: "time", required: true },
      { key: "visit", label: "Typ av besök", type: "choice", required: true, options: ["Mottagning", "Hembesök", "Videobesök", "Telefonbesök", "Provtagning"] },
      { key: "comment", label: "Övriga upplysningar" },
      ...issuer,
    ],
  },
  {
    id: "reseintyg",
    name: "Reseintyg för läkemedel",
    description: "Läkemedel och hjälpmedel som patienten behöver ha med sig på resa.",
    roles: ["doctor"],
    order: [["from", "to"]],
    fields: [
      ...patient,
      { key: "from", label: "Från / From", type: "date", required: true },
      { key: "to", label: "Till / Until", type: "date", required: true },
      { key: "destination", label: "Resmål / Destination", required: true },
      { key: "medicines", label: "Läkemedel, styrka, dosering och mängd", required: true },
      { key: "comment", label: "Övriga upplysningar" },
      ...issuer,
    ],
  },
  {
    id: "fritt",
    name: "Fritt intyg",
    description: "Egen text när inget av de andra passar.",
    roles: ["doctor"],
    fields: [
      ...patient,
      { key: "subject", label: "Intyget avser", required: true },
      { key: "body", label: "Intygets text", required: true },
      ...issuer,
    ],
  },
];

export const templateById = (id: string) => templates.find((t) => t.id === id);

export type Values = Record<string, string>;
/** `field` is the PDF field to show the clinician. */
export class CertificateError extends Error {
  constructor(message: string, public field?: string) { super(message); }
}

const date = /^\d{4}-\d{2}-\d{2}$/, time = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Throws a Swedish, actionable message. Returns only what the clinician may fill in, trimmed. */
export function checkCertificate(template: Template, values: Values): Values {
  const clean: Values = {};
  for (const field of template.fields) {
    if (field.auto) continue;
    const value = (values[field.key] ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim();
    if (!value) {
      if (field.required) throw new CertificateError(`Fyll i fältet "${field.label}".`, field.key);
      continue;
    }
    if (
      (field.type === "date" && !(date.test(value) && !Number.isNaN(Date.parse(value)))) ||
      (field.type === "time" && !time.test(value)) ||
      (field.type === "choice" && !field.options?.includes(value))
    )
      throw new CertificateError(`Kontrollera fältet "${field.label}".`, field.key);
    clean[field.key] = value;
  }
  const name = (key: string) => template.fields.find((f) => f.key === key)!.label;
  for (const group of template.together ?? []) {
    const missing = group.find((key) => !clean[key]);
    if (missing && group.some((key) => clean[key])) throw new CertificateError(`Fyll i fältet "${name(missing)}".`, missing);
  }
  for (const [first, second] of template.order ?? []) {
    if (clean[first] && clean[second] && clean[second] < clean[first])
      throw new CertificateError(`"${name(second)}" kan inte vara före "${name(first)}".`, second);
  }
  return clean;
}

export type CertificateFacts = {
  patient: { name: string; identity: string };
  signer: { name: string; role: string };
  issued: string;
};
export function autoValue(auto: Auto, { patient, signer, issued }: CertificateFacts) {
  switch (auto) {
    case "patient": return patient.name;
    case "identity": return patient.identity;
    case "patientLine": return `${patient.name}, ${patient.identity}`;
    case "signer": return signer.name;
    case "issued": return issued;
  }
}

/** Pixel size of the signature canvas. */
export const signaturePixels = { width: 900, height: 260 } as const;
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
  signer: { name: string; role: string; email?: string | null; phone?: string | null };
  clinic: string;
  email: string | null;
  items: CertificateItem[];
};
