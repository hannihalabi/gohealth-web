import { z } from "zod";
import { authorized, failure, json, requestBody, supabase } from "@/lib/server";
import { changeOwnPassword, RecoveryError } from "@/lib/recovery";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { session, user } = await authorized();
    return json({ ...session, email: user.email ?? undefined });
  } catch (e) {
    return failure(e);
  }
}
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login"), email: z.email(), password: z.string().max(200) }).strict(),
  z.object({ action: z.literal("logout") }).strict(),
  z.object({
    action: z.literal("changePassword"),
    password: z.string().min(12).max(200),
    mfaCode: z.string().regex(/^\d{6}$/).optional(),
  }).strict(),
]);
export async function POST(request: Request) {
  try {
    const body = command.parse(await requestBody(request));
    if (body.action === "changePassword") {
      const { db, user } = await authorized();
      return json(await changeOwnPassword(db.auth, { accountId: user.id, password: body.password, mfaCode: body.mfaCode }));
    }
    const db = await supabase();
    if (body.action === "logout") {
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw error;
      return json({ ok: true });
    }
    const { error } = await db.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });
    if (error)
      return json(
        {
          error: error.status === 429
            ? "För många inloggningsförsök. Vänta en stund innan du försöker igen."
            : "E-postadressen eller GoHealth-lösenordet kunde inte verifieras. Använd Glömt lösenord om du behöver ett nytt lösenord.",
        },
        error.status === 429 ? 429 : 401,
      );
    const session = await db.rpc("clinician_session");
    if (session.error || !(session.data?.access ?? session.data?.staff)) {
      await db.auth.signOut({ scope: "local" });
      return json(
        { error: "Kontot saknar aktiverad personalbehörighet. Öppna Aktivera din behörighet för att acceptera en väntande inbjudan." },
        403,
      );
    }
    return json(session.data);
  } catch (e) {
    if (e instanceof RecoveryError) return json({ error: e.message }, e.status);
    return failure(e);
  }
}
