// Draws the four Hemläkare.se forms that have no hand-made original, in the style of sjukintyg.pdf.
// Run from clinician/: node scripts/build-certificate-forms.mjs
// sjukintyg.pdf and utlatande.pdf are the clinic's own files and are never written here.
import { writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const ink = rgb(0.094, 0.169, 0.188), muted = rgb(0.376, 0.408, 0.42), line = rgb(0.549, 0.584, 0.596), bar = rgb(0.914, 0.925, 0.925);
const left = 40, right = 555, gap = 12;

const issuer = (en) => [
  { section: en ? "Intygsutfärdare / Issued by" : "Intygsutfärdare och vårdgivare" },
  { row: [["issuer", en ? "Utfärdarens namn / Name" : "Utfärdarens namn", 300], ["title", en ? "Befattning / Title" : "Befattning / kompetens"]] },
  { row: [["provider", en ? "Vårdgivare / vårdenhet / adress (Healthcare provider, address)" : "Vårdgivare / vårdenhet / adress"]] },
  { row: [["phone", en ? "Telefon / Phone" : "Telefon", 110], ["email", en ? "E-post / E-mail" : "E-post", 190],
    ["date", en ? "Datum / Date" : "Utfärdandedatum", 85], ["place", en ? "Ort / Place" : "Ort"]] },
];
const patient = (en) => [
  { section: en ? "Patient" : "Patient" },
  { row: [["patient", en ? "Patientens namn / Name" : "Patientens namn", 300], ["pnr", en ? "Personnummer / Personal ID" : "Personnummer"]] },
];
const honest = "Jag intygar att uppgifterna i detta intyg stämmer och bygger på de underlag som anges ovan.";

const forms = {
  friskintyg: {
    kind: "FRISKINTYG", title: "Intyg om hälsotillstånd", statement: honest, signature: "Underskrift",
    body: [...patient(), { section: "Ändamål och undersökning" },
      { row: [["purpose", "Intyget avser"]] },
      { row: [["examined", "Undersökningsdatum", 245], ["validTo", "Giltigt till och med"]] },
      { section: "Bedömning" },
      { row: [["assessment", "Bedömning av hälsotillståndet"]], grow: true },
      { row: [["comment", "Övriga upplysningar"]], height: 44 }, ...issuer()],
  },
  narvaro: {
    kind: "INTYG OM VÅRDBESÖK", title: "Intyg om vårdbesök", signature: "Underskrift",
    statement: "Intyget bekräftar endast besöket och innehåller ingen medicinsk bedömning.",
    body: [...patient(), { section: "Besöket" },
      { row: [["day", "Datum för besöket", 195], ["start", "Från klockan", 148], ["end", "Till klockan"]] },
      { row: [["visit", "Typ av besök"]] },
      { section: "Övriga upplysningar" },
      { row: [["comment", "Upplysningar"]], grow: true }, ...issuer()],
  },
  reseintyg: {
    kind: "RESEINTYG / MEDICAL TRAVEL CERTIFICATE", title: "Läkemedel på resa / Medication for travel", signature: "Underskrift / Signature",
    statement: "Patienten behöver ovanstående för eget bruk. The patient needs the items above for personal use.",
    body: [...patient(true), { section: "Resa / Travel" },
      { row: [["from", "Från / From", 148], ["to", "Till / Until", 148], ["destination", "Resmål / Destination"]] },
      { section: "Läkemedel och hjälpmedel / Medication and devices" },
      { row: [["medicines", "Namn, styrka, dosering och mängd / Name, strength, dose and quantity"]], grow: true },
      { row: [["comment", "Övriga upplysningar / Other information"]], height: 44 }, ...issuer(true)],
  },
  fritt: {
    kind: "INTYG", title: "Intyg", statement: honest, signature: "Underskrift",
    body: [...patient(), { section: "Intyg" },
      { row: [["subject", "Intyget avser"]] },
      { row: [["body", "Intygets text"]], grow: true }, ...issuer()],
  },
};

for (const [id, form] of Object.entries(forms)) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  const text = (value, x, y, size, font = bold, color = ink) => page.drawText(value, { x, y, size, font, color });
  const box = (x, y, width, height) => page.drawRectangle({ x, y, width, height, borderColor: line, borderWidth: 0.6, color: rgb(1, 1, 1) });
  const rule = (y) => page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.6, color: line });

  page.drawRectangle({ x: left, y: 773.89, width: 24, height: 24, color: ink });
  page.drawRectangle({ x: 49, y: 777.89, width: 6, height: 16, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: 44, y: 782.89, width: 16, height: 6, color: rgb(1, 1, 1) });
  text("Hemläkare.se", 73, 779.69, 19);
  // Letter by letter: pdf-lib measures with kerning but draws without it.
  text(form.kind, right - [...form.kind].reduce((sum, c) => sum + regular.widthOfTextAtSize(c, 9), 0), 792.89, 9, regular);
  rule(758.89);
  text(form.title, left, 728.67, 16);

  const top = 712, bottom = 46, signatureHeight = 44, rowHeight = 23, labelRoom = 19, rowGap = 5, sectionRoom = 23;
  const tail = 14 + 17 + signatureHeight;
  // Everything has a fixed height except the one box marked grow, which takes the rest of the page.
  const used = form.body.reduce((sum, part) => sum + (part.section ? sectionRoom : labelRoom + rowGap + (part.grow ? 0 : part.height ?? rowHeight)), 0);
  const grow = top - bottom - tail - used;
  let y = top, number = 0;
  for (const part of form.body) {
    if (part.section) {
      y -= 20;
      page.drawRectangle({ x: left, y, width: right - left, height: 20, color: bar });
      text(`${String(++number).padStart(2, "0")}  ${part.section}`, left + 6, y + 6, 10);
      y -= sectionRoom - 20;
      continue;
    }
    const height = part.grow ? grow : part.height ?? rowHeight;
    y -= labelRoom + height;
    let x = left;
    for (const [key, label, width = right - x] of part.row) {
      text(label, x, y + height + 5, 9);
      box(x, y, width, height);
      const field = pdf.getForm().createTextField(key);
      if (height > 30) field.enableMultiline();
      field.addToPage(page, { x, y, width, height, borderWidth: 0, font: regular });
      field.setFontSize(10);
      x += width + gap;
    }
    y -= rowGap;
  }
  text(form.statement, left, y - 9, 8.5, regular, muted);
  y -= 14;
  text(form.signature, left, y - 11, 9);
  y -= 17 + signatureHeight;
  if (grow < 90) throw new Error(`${id} does not fit: ${grow}`);
  box(left, y, right - left, signatureHeight);
  rule(34);
  text("1/1", right - regular.widthOfTextAtSize("1/1", 8), 22, 8, regular, muted);

  pdf.setTitle(form.title);
  pdf.setAuthor("Hemläkare.se");
  pdf.setCreationDate(new Date("2026-12-02T00:00:00Z"));
  pdf.setModificationDate(new Date("2026-12-02T00:00:00Z"));
  await writeFile(`public/certificates/${id}.pdf`, await pdf.save());
  console.log(id, "main box", Math.round(grow), "pt high, signature at", Math.round(y));
}
