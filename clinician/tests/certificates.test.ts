import assert from "node:assert/strict";
import test from "node:test";
import { createTransport } from "nodemailer";
import { PDFDocument } from "pdf-lib";
import { renderCertificate, wrap, type CertificateInput } from "../src/lib/certificate-pdf";
import { checkCertificate, labelHeight, layout, page, templateById, templates, type Template } from "../src/lib/certificates";
import { certificateMessage, deliver, mailSettings, signerReplyTo } from "../src/lib/mail";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const filled = (t: Template) => Object.fromEntries(t.fields.map((f) =>
  [f.key, f.type === "date" ? "2026-12-01" : f.type === "time" ? "09:30" : f.options?.[0] ?? "Åke har ont i örat, 5 µg"]));
const input = (template: Template): CertificateInput => ({
  id: "00000000-0000-4000-8000-000000000001", template, values: filled(template), place: "Göteborg", signature: png, issued: "2026-12-01",
  patient: { name: "Alex Testsson", identity: "TEST-1" }, signer: { name: "Dr. Test", role: "doctor" }, clinic: "Testmottagningen",
});

test("every form fits on the page above the signature", () => {
  for (const template of templates) {
    for (const box of layout(template)) {
      assert.ok(box.y + labelHeight + box.height <= page.fieldsBottom, `${template.id}.${box.key}`);
      assert.ok(box.x + box.width <= page.width - page.margin + 0.01);
    }
  }
});

test("every form renders as a one page PDF", async () => {
  for (const template of templates) {
    const pdf = await PDFDocument.load(await renderCertificate(input(template)));
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(pdf.getTitle(), template.title);
  }
});

test("validation explains what is wrong", () => {
  const sick = templateById("sjukintyg")!;
  assert.throws(() => checkCertificate(sick, {}, "Lund"), /Fyll i fältet/);
  assert.throws(() => checkCertificate(sick, { ...filled(sick), to: "2026-11-01" }, "Lund"), /kan inte vara före/);
  assert.throws(() => checkCertificate(sick, { ...filled(sick), extent: "10 %" }, "Lund"), /Kontrollera/);
  assert.throws(() => checkCertificate(sick, filled(sick), " "), /ort/);
  assert.deepEqual(Object.keys(checkCertificate(sick, { ...filled(sick), extra: "x" }, "Lund")).includes("extra"), false);
});

test("text that cannot be printed is refused, never cut", async () => {
  const free = templateById("fritt")!;
  const base = input(free);
  await assert.rejects(renderCertificate({ ...base, values: { ...base.values, body: "rad\n".repeat(40) + "slut" } }), /får inte plats/);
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
