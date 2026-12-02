import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createTransport } from "nodemailer";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, type PDFRawStream } from "pdf-lib";
import { readForm } from "../src/lib/certificate-form";
import { openForm, renderCertificate, textSizes, wrap, type CertificateInput } from "../src/lib/certificate-pdf";
import { checkCertificate, templateById, templates, type Template } from "../src/lib/certificates";
import { certificateMessage, deliver, mailSettings, signerReplyTo } from "../src/lib/mail";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const file = (t: Template) => new Uint8Array(readFileSync(new URL(`../public/certificates/${t.id}.pdf`, import.meta.url)));
const filled = (t: Template) => Object.fromEntries(t.fields.filter((f) => !f.auto).map((f) =>
  [f.key, f.type === "date" ? "2026-12-01" : f.type === "time" ? "09:30" : f.options?.[0] ?? "Åke, 5 µg"]));
const input = (template: Template): CertificateInput => ({
  id: "00000000-0000-4000-8000-000000000001", template, form: file(template), values: filled(template), signature: png, issued: "2026-12-01",
  patient: { name: "Alex Testsson", identity: "TEST-1" }, signer: { name: "Dr. Test", role: "doctor" },
});
/** Everything pdf-lib wrote on the pages: it writes text as hex strings. */
function written(pdf: PDFDocument) {
  return pdf.getPages().map((page) => {
    const contents = page.node.Contents(), streams = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
    return streams.map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString("latin1")).join("\n")
      .replace(/<([0-9A-Fa-f]+)>/g, (_, hex) => `(${Buffer.from(hex, "hex").toString("latin1")})`);
  });
}

test("every form has exactly the fields the portal fills in, and a box to sign in", async () => {
  for (const template of templates) {
    const form = readForm(await PDFDocument.load(file(template)));
    assert.deepEqual(form.fields.map((f) => f.name).sort(), template.fields.map((f) => f.key).sort(), template.id);
    assert.ok(form.signature.width > 500 && form.signature.height >= 26, `${template.id} signature`);
    const lowest = Math.max(...form.fields.filter((f) => f.page === form.signature.page).map((f) => f.y + f.height));
    assert.ok(form.signature.y > lowest, `${template.id}: nothing is below the signature`);
  }
});

test("the screen shows the document: all its text and boxes are read", async () => {
  const { form } = await openForm(file(templateById("sjukintyg")!));
  const texts = form.pages.flatMap((p) => p.shapes.flatMap((s) => (s.kind === "text" ? [s.text] : [])));
  for (const text of ["Hemläkare.se", "Underlag för bedömning av arbetsförmåga", "Funktionsnedsättning – relevanta medicinska fynd", "Läkarens underskrift", "2/2"])
    assert.ok(texts.includes(text), text);
  assert.equal(form.pages.length, 2);
});

test("a finished certificate keeps the pages and has no form fields or attachments left", async () => {
  for (const template of templates) {
    const blank = await PDFDocument.load(file(template)), pdf = await PDFDocument.load(await renderCertificate(input(template)));
    assert.equal(pdf.getPageCount(), blank.getPageCount());
    assert.equal(pdf.getTitle(), template.name);
    for (const key of ["AcroForm", "AF", "Names"]) assert.equal(pdf.catalog.has(PDFName.of(key)), false, `${template.id} ${key}`);
    for (const page of pdf.getPages()) assert.equal(page.node.Annots()?.size() ?? 0, 0);
    // Pages of a long statement belong together by the document id.
    for (const text of written(pdf)) assert.ok(text.includes("Dokument-ID 00000000-0000-4000-8000-000000000001"));
  }
});

test("patient, signer and date never come from the browser", async () => {
  for (const template of templates) {
    const forged = Object.fromEntries(template.fields.filter((f) => f.auto).map((f) => [f.key, "Forged"]));
    const base = input(template), text = written(await PDFDocument.load(await renderCertificate({ ...base, values: { ...base.values, ...forged } }))).join("\n");
    assert.ok(!text.includes("Forged"), template.id);
    for (const real of ["Alex Testsson", "TEST-1", "Dr. Test", "2026-12-01"]) assert.ok(text.includes(real), `${template.id} ${real}`);
  }
});

test("validation explains what is wrong and where", () => {
  const sick = templateById("sjukintyg")!, ok = filled(sick);
  const fails = (values: Record<string, string>, message: RegExp, field: string) =>
    assert.throws(() => checkCertificate(sick, values), (e: { message: string; field?: string }) => message.test(e.message) && e.field === field);
  fails({}, /Fyll i fältet/, "work");
  fails({ ...ok, to0: "2026-11-01" }, /kan inte vara före/, "to0");
  fails({ ...ok, grade0: "10" }, /Kontrollera/, "grade0");
  fails({ ...ok, to1: "" }, /Fyll i fältet "Till, andra perioden"/, "to1");
  fails({ ...ok, place: " " }, /Ort/, "place");
  assert.equal("grade1" in checkCertificate(sick, { ...ok, grade1: "", from1: "", to1: "" }), false, "the second period is optional");
  assert.equal("extra" in checkCertificate(sick, { ...ok, extra: "x" }), false);
});

test("long text shrinks to fit its box and is refused, never cut", async () => {
  const free = templateById("fritt")!, base = input(free), { form, fit } = await openForm(base.form);
  const box = form.fields.find((f) => f.name === "body")!;
  assert.equal(fit("Kort text.", box)!.size, textSizes.largest);
  const shrunk = fit("rad\n".repeat(22) + "slut", box)!;
  assert.ok(shrunk.size < textSizes.largest && shrunk.size >= textSizes.smallest);
  assert.ok(shrunk.lines.length * shrunk.size * textSizes.lineHeight <= box.height);
  assert.equal(fit("rad\n".repeat(60), box), null);
  await assert.rejects(renderCertificate({ ...base, values: { ...base.values, body: "rad\n".repeat(60) + "slut" } }), /får inte plats/);
  await assert.rejects(renderCertificate({ ...base, values: { ...base.values, body: "Bra 👍" } }), /tecken/);
  await assert.rejects(renderCertificate({ ...base, signature: "data:image/png;base64,AAAA" }), /Signaturen/);
});

test("wrapping splits long words and keeps line breaks", () => {
  assert.deepEqual(wrap("abcdefgh ij\n\nk", (s) => s.length <= 4), ["abcd", "efgh", "ij", "", "k"]);
});

test("mail needs configuration and carries no health data outside the attachment", async () => {
  assert.equal(mailSettings({}), null);
  const settings = mailSettings({ SMTP_HOST: "smtp.example.invalid", SMTP_USER: "a@example.invalid", SMTP_PASSWORD: "x" })!;
  assert.equal(settings.port, 465);
  const env = { SMTP_HOST: "smtp.example.invalid", SMTP_USER: "a@example.invalid", SMTP_PASSWORD: "x" };
  assert.equal(mailSettings({ ...env, SMTP_FROM: "GoHealth Intyg" })!.from, '"GoHealth Intyg" <a@example.invalid>');
  assert.equal(mailSettings({ ...env, SMTP_FROM: "GoHealth <b@example.invalid>" })!.from, "GoHealth <b@example.invalid>");
  const message = certificateMessage(settings.from, "p@example.invalid", "Testmottagningen", "Dr. Test", "intyg.pdf", new Uint8Array([1, 2]));
  assert.doesNotMatch(message.subject + message.text, /sjuk|diagnos/i);
  const transport = createTransport({ jsonTransport: true });
  await deliver(transport, message);
  await assert.rejects(deliver({ sendMail: async () => ({ rejected: ["p@example.invalid"] }) } as never, message), /rejected/);
});

test("answers go to the signer only on the clinic's own domain", () => {
  assert.equal(signerReplyTo("lakare@clinic.invalid", "Henrik@Clinic.invalid"), "Henrik@Clinic.invalid");
  for (const other of ["henrik@private.invalid", "henrik@sub.clinic.invalid", "a@clinic.invalid, b@clinic.invalid", "", null, undefined])
    assert.equal(signerReplyTo("lakare@clinic.invalid", other), undefined);
  const message = certificateMessage("a@clinic.invalid", "p@example.invalid", "Mottagningen", "Dr. Test", "i.pdf", new Uint8Array([1]), "dr@clinic.invalid");
  assert.equal(message.replyTo, "dr@clinic.invalid");
  assert.match(message.text, /svaret till Dr\. Test/);
});
