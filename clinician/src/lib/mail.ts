// Outgoing certificate e-mail over SMTP. Server only; the credentials live in the hosting environment.
import { createTransport, type Transporter } from "nodemailer";

export type MailSettings = { host: string; port: number; user: string; password: string; from: string };

export function mailSettings(env: Record<string, string | undefined> = process.env): MailSettings | null {
  const host = env.SMTP_HOST, user = env.SMTP_USER, password = env.SMTP_PASSWORD;
  if (!host || !user || !password) return null;
  // SMTP_FROM may be a whole sender ("Namn <adress>") or just the display name, which then uses the account's address.
  const sender = env.SMTP_FROM?.trim();
  const from = !sender ? user : sender.includes("@") ? sender : `"${sender.replace(/["\\<>\r\n]/g, "")}" <${user}>`;
  return { host, user, password, from, port: Number(env.SMTP_PORT) || 465 };
}

export function transportFor(settings: MailSettings) {
  return createTransport({
    host: settings.host,
    port: settings.port,
    // 465 is TLS from the start; other ports must upgrade with STARTTLS before anything is sent.
    secure: settings.port === 465,
    requireTLS: true,
    auth: { user: settings.user, pass: settings.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

/**
 * Where the patient's answer goes: the signer's login address, but only when it is on the clinic's own mail domain.
 * A private address used for logging in is never shown to a patient.
 */
export function signerReplyTo(accountUser: string, signerEmail: string | null | undefined) {
  const domain = (address: string) => /^[^@\s<>,;"]+@([^@\s<>,;"]+)$/.exec(address)?.[1].toLowerCase();
  const own = domain(accountUser);
  return signerEmail && own && domain(signerEmail) === own ? signerEmail : undefined;
}

/** The subject and text say nothing about the patient or the kind of certificate: that stays in the attachment. */
export function certificateMessage(from: string, to: string, clinic: string, signer: string, fileName: string, pdf: Uint8Array, replyTo?: string) {
  const questions = replyTo
    ? `Svarar du på det här mejlet går svaret till ${signer}. Skriv inte uppgifter om din hälsa i mejl, utan använd GoHealth-appen för det.`
    : "Har du frågor? Skriv till vårdteamet i GoHealth-appen. Svara inte på det här mejlet med uppgifter om din hälsa.";
  return {
    from,
    to,
    ...(replyTo ? { replyTo } : {}),
    subject: "Ditt intyg från Hemläkare.se",
    text: `Hej!\n\nHär kommer intyget som ${signer} vid ${clinic} har utfärdat och signerat. Det finns bifogat som PDF.\n\n${questions}\n\nHälsningar\n${clinic}`,
    attachments: [{ filename: fileName, content: Buffer.from(pdf), contentType: "application/pdf" }],
  };
}

export async function deliver(transport: Pick<Transporter, "sendMail">, message: ReturnType<typeof certificateMessage>) {
  const result = await transport.sendMail(message);
  if (Array.isArray(result.rejected) && result.rejected.length) throw new Error("Recipient rejected");
}
