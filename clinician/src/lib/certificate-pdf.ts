import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import {
  CertificateError, checkCertificate, labelHeight, layout, page, placeArea, signatureArea, textStyle,
  type Template, type Values,
} from "./certificates";
import { roleName } from "./history";

export type CertificateInput = {
  id: string;
  template: Template;
  values: Values;
  place: string;
  /** PNG data URL from the signature canvas. */
  signature: string;
  issued: string;
  patient: { name: string; identity: string };
  signer: { name: string; role: string };
  clinic: string;
};

const ink = rgb(0.16, 0.13, 0.21), muted = rgb(0.45, 0.42, 0.48), plum = rgb(0.44, 0.22, 0.34),
  line = rgb(0.84, 0.82, 0.85), tint = rgb(0.968, 0.963, 0.976);

/** Word wrap to a width; words longer than the line are split. */
export function wrap(text: string, fits: (candidate: string) => boolean) {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let current = "";
    for (const word of paragraph.split(" ")) {
      const candidate = current ? `${current} ${word}` : word;
      if (fits(candidate)) {
        current = candidate;
        continue;
      }
      if (current) out.push(current);
      current = "";
      for (const char of word) {
        if (current && !fits(current + char)) {
          out.push(current);
          current = "";
        }
        current += char;
      }
    }
    out.push(current);
  }
  return out;
}

/** Builds the signed, flattened A4 certificate. Used by the server for sending and by the portal for previews. */
export async function renderCertificate(input: CertificateInput): Promise<Uint8Array> {
  const { template } = input;
  const values = checkCertificate(template, input.values, input.place);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const sheet = pdf.addPage([page.width, page.height]);
  const right = page.width - page.margin;
  pdf.setTitle(template.title);
  pdf.setAuthor(input.clinic);
  pdf.setCreator("GoHealth");

  const measure = (text: string, font: PDFFont, size: number, label: string) => {
    try {
      return font.widthOfTextAtSize(text, size);
    } catch {
      throw new CertificateError(`"${label}" innehåller tecken som inte kan skrivas i PDF-filen, till exempel emojier.`);
    }
  };
  /** Draws one line with its top at y. */
  const text = (value: string, x: number, y: number, size = 10, font = regular, color = ink) =>
    sheet.drawText(value, { x, y: page.height - y - size * 0.82, size, font, color });
  const rect = (x: number, y: number, width: number, height: number, fill?: typeof tint) =>
    sheet.drawRectangle({ x, y: page.height - y - height, width, height, color: fill, borderColor: line, borderWidth: fill ? 0 : 0.7 });
  const rule = (y: number) =>
    sheet.drawLine({ start: { x: page.margin, y: page.height - y }, end: { x: right, y: page.height - y }, thickness: 0.7, color: line });
  const fit = (value: string, width: number, size: number, font: PDFFont, label: string, maxLines: number) => {
    const lines = wrap(value, (c) => measure(c, font, size, label) <= width);
    if (lines.length > maxLines) throw new CertificateError(`Texten får inte plats i fältet "${label}". Korta ned den.`);
    return lines;
  };

  text("GoHealth", page.margin, 38, 16, bold, plum);
  fit(input.clinic, 300, 9, regular, "Mottagning", 2).forEach((l, i) => text(l, page.margin, 58 + i * 11, 9, regular, muted));
  const issued = `Utfärdat ${input.issued}`;
  text(issued, right - measure(issued, regular, 9, "Datum"), 42, 9, regular, muted);
  rule(82);
  text(template.title, page.margin, 96, 17, bold);
  fit(template.intro, right - page.margin, 9.5, regular, "Inledning", 2).forEach((l, i) => text(l, page.margin, 122 + i * 12, 9.5, regular, muted));

  rect(page.margin, 150, right - page.margin, 44, tint);
  text("Patient", page.margin + 10, 157, 8, regular, muted);
  fit(input.patient.name, 300, 11, bold, "Patient", 1).forEach((l) => text(l, page.margin + 10, 172, 11, bold));
  text("Personnummer / identitet", 380, 157, 8, regular, muted);
  text(input.patient.identity, 380, 172, 11, bold);

  for (const box of layout(template)) {
    text(box.label, box.x, box.y, 8, bold, muted);
    const top = box.y + labelHeight, value = values[box.key] ?? "";
    if (box.type === "choice") {
      let x = box.x;
      for (const option of box.options ?? []) {
        rect(x, top + 6, 10, 10);
        if (option === value) text("X", x + 1.8, top + 6.8, 10, bold);
        text(option, x + 15, top + 7, textStyle.size);
        x += 15 + measure(option, regular, textStyle.size, box.label) + 22;
      }
      continue;
    }
    rect(box.x, top, box.width, box.height);
    const width = box.width - textStyle.padding * 2;
    const maxLines = box.type === "textarea" ? box.lines ?? 4 : 1;
    fit(value, width, textStyle.size, regular, box.label, maxLines).forEach((l, i) =>
      text(l, box.x + textStyle.padding, top + (box.type === "textarea" ? textStyle.padding + 1.5 : 6.5) + i * textStyle.lineHeight, textStyle.size));
  }

  fit(template.statement, right - page.margin, 9, regular, "Intygande", 2).forEach((l, i) => text(l, page.margin, 624 + i * 12, 9));
  rule(656);
  text("Ort", placeArea.x, placeArea.y - labelHeight, 8, bold, muted);
  fit(input.place.trim(), placeArea.width, textStyle.size, regular, "Ort", 1).forEach((l) => text(l, placeArea.x, placeArea.y + 6, textStyle.size));
  text("Datum för signering", placeArea.x, 720, 8, bold, muted);
  text(input.issued, placeArea.x, 733, textStyle.size);

  text("Underskrift", signatureArea.x, signatureArea.y - labelHeight, 8, bold, muted);
  let image;
  try {
    image = await pdf.embedPng(input.signature);
  } catch {
    throw new CertificateError("Signaturen kunde inte läsas. Rensa och signera igen.");
  }
  const scale = Math.min(signatureArea.width / image.width, signatureArea.height / image.height);
  sheet.drawImage(image, {
    x: signatureArea.x, y: page.height - signatureArea.y - signatureArea.height,
    width: image.width * scale, height: image.height * scale,
  });
  const under = signatureArea.y + signatureArea.height;
  sheet.drawLine({ start: { x: signatureArea.x, y: page.height - under }, end: { x: right, y: page.height - under }, thickness: 0.8, color: ink });
  text(input.signer.name, signatureArea.x, under + 6, 10, bold);
  text(`${roleName(input.signer.role) ?? input.signer.role}, ${input.clinic}`.slice(0, 60), signatureArea.x, under + 20, 8.5, regular, muted);
  text(`Dokument-ID ${input.id}`, page.margin, 812, 7.5, regular, muted);
  return pdf.save();
}
