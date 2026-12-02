import { PDFDocument, PDFName, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { readForm, type CertificateForm, type FormField } from "./certificate-form";
import { autoValue, CertificateError, checkCertificate, type CertificateFacts, type Template, type Values } from "./certificates";

export type CertificateInput = CertificateFacts & {
  id: string;
  template: Template;
  /** The blank form: public/certificates/<template id>.pdf. */
  form: Uint8Array;
  values: Values;
  /** PNG data URL from the signature canvas. */
  signature: string;
};

const ink = rgb(0.094, 0.169, 0.188), muted = rgb(0.376, 0.408, 0.42);
export const textSizes = { largest: 10, smallest: 7, step: 0.5, lineHeight: 1.25, paddingX: 5, paddingY: 4 } as const;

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

/** Widths letter by letter: pdf-lib measures whole strings with kerning but draws them without it. */
function measurer(font: PDFFont) {
  const widths = new Map<string, number>();
  return (text: string) => {
    let sum = 0;
    for (const char of text) {
      let width = widths.get(char);
      if (width === undefined) widths.set(char, (width = font.widthOfTextAtSize(char, 1)));
      sum += width;
    }
    return sum;
  };
}

export type Fitted = { size: number; lines: string[] };
/** Throws when a character cannot be printed. */
export type Fit = (value: string, field: Pick<FormField, "width" | "height" | "multiline">) => Fitted | null;
/** The largest text size at which the value fits its box, or null when it is too long even at the smallest. */
function fitter(font: PDFFont): Fit {
  const measure = measurer(font);
  return (value, field) => {
    const width = field.width - textSizes.paddingX * 2;
    for (let size: number = textSizes.largest; size >= textSizes.smallest; size -= textSizes.step) {
      const lines = field.multiline ? wrap(value, (c) => measure(c) * size <= width) : [value.replaceAll("\n", " ")];
      const fits = field.multiline
        ? lines.length * size * textSizes.lineHeight <= field.height - textSizes.paddingY * 2
        : measure(lines[0]) * size <= width;
      if (fits) return { size, lines };
    }
    return null;
  };
}

/** For the portal: the form's pages and fields, and the same text fitting the PDF uses. */
export async function openForm(bytes: Uint8Array): Promise<{ form: CertificateForm; fit: Fit }> {
  const form = readForm(await PDFDocument.load(bytes, { updateMetadata: false }));
  return { form, fit: fitter(await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica)) };
}

/**
 * Fills in and signs the form. The pages are copied to a new document without their form fields, so what was written
 * is part of the page. Used by the server for sending and by the portal to check everything before that.
 */
export async function renderCertificate(input: CertificateInput): Promise<Uint8Array> {
  const { template } = input;
  const values = checkCertificate(template, input.values);
  const blank = await PDFDocument.load(input.form, { updateMetadata: false });
  const form = readForm(blank);
  for (const page of blank.getPages()) page.node.delete(PDFName.of("Annots"));
  const pdf = await PDFDocument.create();
  for (const page of await pdf.copyPages(blank, blank.getPageIndices())) pdf.addPage(page);
  const pages = pdf.getPages(), font = await pdf.embedFont(StandardFonts.Helvetica), fit = fitter(font);
  pdf.setTitle(template.name);
  pdf.setAuthor("Hemläkare.se");
  pdf.setCreator("GoHealth");

  for (const spec of template.fields) {
    const field = form.fields.find((f) => f.name === spec.key);
    if (!field) throw new Error(`${template.id}.pdf has no field "${spec.key}"`);
    const value = spec.auto ? autoValue(spec.auto, input) : values[spec.key];
    if (!value) continue;
    let fitted: Fitted | null;
    try {
      fitted = fit(value, field);
    } catch {
      throw new CertificateError(`"${spec.label}" innehåller tecken som inte kan skrivas i PDF-filen, till exempel emojier.`, spec.key);
    }
    if (!fitted) throw new CertificateError(`Texten får inte plats i fältet "${spec.label}". Korta ned den.`, spec.key);
    const { size, lines } = fitted, page = pages[field.page], top = page.getHeight() - field.y;
    lines.forEach((line, i) => page.drawText(line, {
      x: field.x + textSizes.paddingX, size, font, color: ink,
      y: field.multiline ? top - textSizes.paddingY - size * 0.95 - i * size * textSizes.lineHeight : top - field.height / 2 - size * 0.35,
    }));
  }

  let image;
  try {
    image = await pdf.embedPng(input.signature);
  } catch {
    throw new CertificateError("Signaturen kunde inte läsas. Rensa och signera igen.");
  }
  const box = form.signature, sheet = pages[box.page];
  const scale = Math.min((box.width - 16) / image.width, (box.height - 4) / image.height);
  sheet.drawImage(image, {
    x: box.x + 8, y: sheet.getHeight() - box.y - box.height / 2 - (image.height * scale) / 2,
    width: image.width * scale, height: image.height * scale,
  });
  for (const page of pages) page.drawText(`Dokument-ID ${input.id}`, { x: 40, y: page.getHeight() - form.footer, size: 7, font, color: muted });
  return pdf.save();
}
