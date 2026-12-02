import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { portalSessionReady } from "@/lib/administration";
import { renderCertificate } from "@/lib/certificate-pdf";
import {
  CertificateError, certificateFileName, emailSchema, signatureSchema, templateById, todayInStockholm,
  type CertificateContext,
} from "@/lib/certificates";
import { certificateMessage, deliver, mailSettings, signerReplyTo, transportFor, type MailSettings } from "@/lib/mail";
import { ApiError, authorized, failure, json, requestBody } from "@/lib/server";

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("context"), patientId: z.uuid() }).strict(),
  z.object({
    action: z.literal("send"),
    patientId: z.uuid(),
    id: z.uuid(),
    template: z.string().max(40),
    values: z.record(z.string().max(40), z.string().max(4000)),
    signature: signatureSchema,
    email: emailSchema,
  }).strict(),
  z.object({ action: z.literal("retry"), id: z.uuid(), email: emailSchema }).strict(),
  z.object({ action: z.literal("pdf"), id: z.uuid() }).strict(),
]);

type Db = Awaited<ReturnType<typeof authorized>>["db"];
type Stored = { pdf: string; template: string; recipient: string; signedBy: string; clinic: string; issued: string };

async function call<T>(db: Db, action: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc("clinician_certificates", { p_action: action, p_args: args });
  if (error) throw error;
  return data as T;
}

function requireMail() {
  const settings = mailSettings();
  if (!settings) throw new ApiError(503, "E-postutskick är inte konfigurerat. Intyget har inte skickats. Kontakta administratören.");
  return settings;
}

type Colleague = { name: string; email: string | null; phone: string | null; self: boolean };
async function colleagues(db: Db) {
  const { data, error } = await db.rpc("clinician_colleagues");
  return error ? [] : (data as { colleagues: Colleague[] }).colleagues;
}
/** The e-mail of a signer who is not the person sending now. An ambiguous name gives none rather than a guess. */
async function colleagueEmail(db: Db, name: string) {
  const emails = new Set((await colleagues(db)).filter((c) => c.name === name).map((c) => c.email));
  return emails.size === 1 ? [...emails][0] : null;
}

/** Mails a stored certificate and records the outcome. A failed one stays in the list and can be sent again. */
async function send(db: Db, id: string, stored: Stored, settings: MailSettings, signerEmail: string | null | undefined) {
  const template = templateById(stored.template);
  if (!template) throw new ApiError(400, "Okänd blankett.");
  try {
    await deliver(transportFor(settings), certificateMessage(settings.from, stored.recipient, stored.clinic, stored.signedBy,
      certificateFileName(template, stored.issued), Buffer.from(stored.pdf, "base64"), signerReplyTo(settings.user, signerEmail)));
  } catch (error) {
    // Only the error code is logged: no address, no content.
    console.error("certificate mail failed", (error as { code?: string }).code ?? "unknown");
    await call(db, "result", { id, sent: false });
    throw new ApiError(502, "Mejlet kunde inte skickas. Intyget är sparat; kontrollera adressen och välj Skicka igen.");
  }
  await call(db, "result", { id, sent: true });
}

export async function POST(request: Request) {
  try {
    const body = command.parse(await requestBody(request));
    const { db, user, session } = await authorized();
    if (!(session.clinical ?? session.staff) || !portalSessionReady(session))
      throw new ApiError(403, "Logga in med ditt vårdgivarkonto för att fortsätta.");
    switch (body.action) {
      case "context": {
        const [context, staff] = await Promise.all([
          call<CertificateContext>(db, "context", { patient: body.patientId }), colleagues(db),
        ]);
        // Suggestions for the issuer fields. As in the mail, a private login address is never put in front of a patient.
        const settings = mailSettings();
        return json({ ...context, signer: {
          ...context.signer,
          email: (settings && signerReplyTo(settings.user, user.email)) ?? null,
          phone: staff.find((c) => c.self)?.phone ?? null,
        } });
      }
      case "pdf":
        return json(await call(db, "pdf", { id: body.id }));
      case "retry": {
        const settings = requireMail();
        const stored = await call<Stored>(db, "retry", { id: body.id, recipient: body.email });
        // Someone else may be resending: the answer still goes to whoever signed.
        await send(db, body.id, stored, settings, await colleagueEmail(db, stored.signedBy));
        return json({ ok: true });
      }
      case "send": {
        // Checked before anything is saved, so a missing configuration never leaves a half-sent certificate.
        const settings = requireMail();
        const template = templateById(body.template);
        if (!template) throw new ApiError(400, "Okänd blankett.");
        // Patient and signer come from the database, never from the browser.
        const context = await call<CertificateContext>(db, "context", { patient: body.patientId });
        const issued = todayInStockholm();
        const pdf = await renderCertificate({
          id: body.id, template, values: body.values, signature: body.signature, issued,
          form: await readFile(join(process.cwd(), "public", "certificates", `${template.id}.pdf`)),
          patient: context.patient, signer: context.signer,
        });
        const stored = await call<Stored>(db, "create", {
          patient: body.patientId, id: body.id, template: template.id, title: template.name,
          recipient: body.email, pdf: Buffer.from(pdf).toString("base64"),
        });
        await send(db, body.id, stored, settings, user.email);
        return json({ ok: true });
      }
    }
  } catch (error) {
    if (error instanceof CertificateError) return failure(new ApiError(400, error.message));
    if (error && typeof error === "object" && "message" in error) {
      const known: Record<string, string> = {
        "Certificate already sent": "Intyget är redan skickat.",
        "Certificate sending": "Intyget skickas redan. Vänta en stund och uppdatera listan.",
        "Verified identity required": "Kontokopplingen måste verifieras innan intyg kan skickas.",
        "Role not allowed": "Din yrkesroll får inte signera den här blanketten.",
      };
      const message = known[String(error.message)];
      if (message) return failure(new ApiError(400, message));
    }
    return failure(error);
  }
}
