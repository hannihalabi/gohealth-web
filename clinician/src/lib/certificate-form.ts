import {
  decodePDFRawStream, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString,
  type PDFDocument, type PDFPage,
} from "pdf-lib";

// Reads a blank certificate PDF: its fields, and its lines, boxes and text as simple shapes the portal can draw as SVG.
// That way the sheet on screen is the document itself. Coordinates are PDF points with the origin at the top left.

export type Shape =
  | { kind: "path"; d: string; fill?: string; stroke?: string; width: number }
  | { kind: "text"; x: number; y: number; size: number; bold: boolean; fill: string; text: string };
export type Box = { page: number; x: number; y: number; width: number; height: number };
export type FormField = Box & { name: string; multiline: boolean; maxLength?: number };
export type CertificateForm = {
  pages: { width: number; height: number; shapes: Shape[] }[];
  fields: FormField[];
  /** The lowest box on the last page. */
  signature: Box;
  /** Baseline of the page number, where the document id goes. */
  footer: number;
};

type Operand = number | string | Operand[] | { name: string };
const latin = new TextDecoder("windows-1252");

/** Splits a content stream into operators with their operands. Strings come back as text. */
function* operations(source: string): Generator<[string, Operand[]]> {
  const tokens = /\s+|%[^\n\r]*|\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>|\[|\]|\/[^\s()<>[\]/%]*|[^\s()<>[\]/%]+/gy;
  let operands: Operand[] = [], list: Operand[] | null = null, end = 0;
  for (let match = tokens.exec(source); match; match = tokens.exec(source)) {
    end = tokens.lastIndex;
    const token = match[0], add = (value: Operand) => void (list ?? operands).push(value);
    if (/^[\s%]/.test(token)) continue;
    if (token === "[") list = [];
    else if (token === "]") { operands.push(list ?? []); list = null; }
    else if (token[0] === "(") add(latin.decode(PDFString.of(token.slice(1, -1)).asBytes()));
    else if (token[0] === "<") add(latin.decode(PDFHexString.of(token.slice(1, -1).replace(/\s/g, "")).asBytes()));
    else if (token[0] === "/") add({ name: token.slice(1) });
    else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) add(Number(token));
    else { yield [token, operands]; operands = []; }
  }
  if (end !== source.length) throw new Error("Unreadable page content in the certificate form");
}

function readPage(pdf: PDFDocument, page: PDFPage) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => pdf.context.lookup(ref)) : [contents];
  const source = streams.map((s) => Array.from(decodePDFRawStream(s as PDFRawStream).decode(), (b) => String.fromCharCode(b)).join("")).join("\n");
  const fonts = page.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict);
  const height = page.getHeight(), round = (n: number) => Math.round(n * 100) / 100;
  const hex = (parts: number[]) => "#" + parts.map((p) => Math.round(p * 255).toString(16).padStart(2, "0")).join("");

  const shapes: Shape[] = [], boxes: Omit<Box, "page">[] = [];
  let state = { tx: 0, ty: 0, fill: "#000000", stroke: "#000000", width: 1, bold: false, size: 0 };
  const saved: (typeof state)[] = [];
  let path: { d: string; points: [number, number][] } = { d: "", points: [] }, text = { x: 0, y: 0 };
  const point = (x: number, y: number): [number, number] => [round(x + state.tx), round(height - y - state.ty)];
  const to = (command: string, x: number, y: number) => {
    const p = point(x, y);
    path.points.push(p);
    path.d += `${command}${p[0]} ${p[1]}`;
  };
  const paint = (fill: boolean, stroke: boolean) => {
    if (path.d) shapes.push({ kind: "path", d: path.d, width: state.width, ...(fill ? { fill: state.fill } : {}), ...(stroke ? { stroke: state.stroke } : {}) });
    if (stroke && path.points.length) {
      const xs = path.points.map((p) => p[0]), ys = path.points.map((p) => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys), box = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
      if (box.height > 10) boxes.push(box);
    }
    path = { d: "", points: [] };
  };
  const show = (value: string) => {
    if (!value) return;
    const [x, y] = point(text.x, text.y);
    shapes.push({ kind: "text", x, y, size: state.size, bold: state.bold, fill: state.fill, text: value });
  };

  for (const [operator, operands] of operations(source)) {
    const n = operands.filter((o): o is number => typeof o === "number");
    switch (operator) {
      case "q": saved.push({ ...state }); break;
      case "Q": state = saved.pop() ?? state; break;
      case "cm":
        if (n[0] !== 1 || n[1] || n[2] || n[3] !== 1) throw new Error("Scaled or rotated content in the certificate form");
        state.tx += n[4]; state.ty += n[5];
        break;
      case "rg": state.fill = hex(n); break;
      case "RG": state.stroke = hex(n); break;
      case "w": state.width = n[0]; break;
      case "m": to("M", n[0], n[1]); break;
      case "l": to("L", n[0], n[1]); break;
      case "h": path.d += "Z"; break;
      case "re":
        to("M", n[0], n[1]); to("L", n[0] + n[2], n[1]); to("L", n[0] + n[2], n[1] + n[3]); to("L", n[0], n[1] + n[3]);
        path.d += "Z";
        break;
      case "f": case "f*": paint(true, false); break;
      case "S": paint(false, true); break;
      case "B": case "B*": paint(true, true); break;
      case "n": path = { d: "", points: [] }; break;
      case "BT": text = { x: 0, y: 0 }; break;
      case "Tf": {
        const font = fonts?.lookup(PDFName.of((operands[0] as { name: string }).name), PDFDict);
        state.bold = String(font?.get(PDFName.of("BaseFont"))).includes("Bold");
        state.size = n[0];
        break;
      }
      case "Tm": text = { x: n[4], y: n[5] }; break;
      case "Td": text = { x: text.x + n[0], y: text.y + n[1] }; break;
      case "Tj": show(String(operands[0])); break;
      case "TJ": show((operands[0] as Operand[]).filter((o) => typeof o === "string").join("")); break;
      // Dash pattern, line joins, text leading and graphics state do not change how these forms look.
      case "ET": case "TL": case "T*": case "d": case "j": case "J": case "gs": break;
      default: throw new Error(`Unsupported content "${operator}" in the certificate form`);
    }
  }
  return { width: page.getWidth(), height, shapes, boxes };
}

export function readForm(pdf: PDFDocument): CertificateForm {
  const read = pdf.getPages().map((page) => readPage(pdf, page));
  const fields = pdf.getPages().flatMap((page, index) => (page.node.Annots()?.asArray() ?? []).flatMap((ref): FormField[] => {
    const widget = pdf.context.lookup(ref, PDFDict), parent = widget.lookupMaybe(PDFName.of("Parent"), PDFDict);
    // A field and its box are either one object or a parent and a child.
    const read = (key: string) => widget.lookup(PDFName.of(key)) ?? parent?.lookup(PDFName.of(key));
    const name = read("T"), flags = read("Ff"), max = read("MaxLen");
    if (String(read("FT")) !== "/Tx" || !(name instanceof PDFString || name instanceof PDFHexString)) return [];
    const rect = widget.lookup(PDFName.of("Rect"), PDFArray).asArray().map((v) => (v as PDFNumber).asNumber());
    return [{
      name: name.decodeText(), page: index, x: rect[0], y: page.getHeight() - rect[3], width: rect[2] - rect[0], height: rect[3] - rect[1],
      multiline: flags instanceof PDFNumber && (flags.asNumber() & 4096) !== 0,
      ...(max instanceof PDFNumber ? { maxLength: max.asNumber() } : {}),
    }];
  }));
  const last = read.length - 1, box = read[last].boxes.reduce((low, b) => (b.y > low.y ? b : low));
  const number = read[last].shapes.find((s) => s.kind === "text" && /^\d+\/\d+$/.test(s.text));
  return {
    pages: read.map(({ width, height, shapes }) => ({ width, height, shapes })),
    fields, signature: { page: last, ...box }, footer: number?.kind === "text" ? number.y : read[last].height - 22,
  };
}
