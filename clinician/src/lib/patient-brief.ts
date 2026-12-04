// The patient's assistant: a short summary before a call with one patient, built in the portal from the journal, the
// shared health data, the conversation's counts and the clinician's own bookings. Like the start page assistant, no
// external AI service is called and nothing leaves the system.
import type { Mood } from "./assistant";
import { addDays, stockholmDate } from "./booking";
import type { ClinicalRecord, Patient } from "./model";
import { comparable, compare, labScreening, sleepBand, weeklyActivityGoal, type Comparison } from "./patient-overview";
import { seriesFor, type TrendRow } from "./vitals-trend";

export type BriefMeeting = { starts_at: string; ends_at: string; visit_type: string };
export type BriefMessages = { count: number; waiting: number };
/** What is fetched when the clinician asks for a summary. Null means it could not be read, not that there is none. */
export type BriefData = { series: TrendRow[] | null; messages: BriefMessages | null; meetings: BriefMeeting[] | null; at: string };
export type BriefTab = "messages" | "lab" | "imaging" | "vaccination" | "vitals";
export type BriefFocus = {
  id: string;
  label: string;
  count?: number;
  tone: "alert" | "warn" | "calm";
  /** Opens a tab, or a metric under Vitalparametrar. */
  tab?: BriefTab;
  metric?: string;
};
export type PatientBrief = { title: string; subtitle: string; mood: Mood; lines: string[]; focus: BriefFocus[] };

const zone = "Europe/Stockholm";
const whole = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: zone });
// "ons 9 dec", not "ons 9 dec.": the abbreviation point reads badly before a colon or a bracket.
const dayText = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { weekday: "short", day: "numeric", month: "short", timeZone: zone }).replaceAll(".", "");
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: zone }).replaceAll(".", "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const visit: Record<string, string> = { video: "videosamtal", phone: "telefonsamtal", clinic: "besök" };
const hoursMinutes = (minutes: number) => {
  const m = Math.round(minutes), h = Math.floor(m / 60);
  return h ? (m % 60 ? `${h} h ${m % 60} min` : `${h} h`) : `${m} min`;
};
function join(parts: string[]) {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} och ${parts[parts.length - 1]}`;
}

/** First name for a friendly heading; the full name stays in the subtitle. */
export function firstName(name: string) {
  return name.replace(/\s*\(.*\)\s*$/, "").trim().split(/\s+/)[0] || name;
}

/**
 * Age from a Swedish personal or coordination number (YYMMDD-NNNN, YYYYMMDDNNNN, with or without a separator,
 * "+" for people over 100). Null for anything else, such as a test label or an invalid date.
 */
export function ageFromIdentity(label: string | null | undefined, now = new Date()): number | null {
  const m = /^(\d{2})?(\d{2})(\d{2})(\d{2})([-+])?\d{4}$/.exec((label ?? "").replace(/\s/g, ""));
  if (!m) return null;
  const [, century, yy, mm, dd, sep] = m;
  const month = Number(mm);
  let day = Number(dd);
  if (day > 60) day -= 60; // coordination number
  const [y, mo, d] = stockholmDate(now).split("-").map(Number);
  const born = (year: number) => year * 10000 + month * 100 + day;
  const today = y * 10000 + mo * 100 + d;
  let year: number;
  if (century) year = Number(century + yy);
  else {
    year = 2000 + Number(yy);
    if (born(year) > today) year -= 100;
    if (sep === "+") year -= 100;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || born(year) > today) return null;
  const age = y - year - (mo * 100 + d < month * 100 + day ? 1 : 0);
  return age >= 0 && age <= 130 ? age : null;
}

function meetingLine(meetings: BriefMeeting[], name: string, now: Date): { line: string; chip: BriefFocus } | null {
  const next = meetings.filter((m) => Date.parse(m.ends_at) > now.getTime()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  if (!next) return null;
  const kind = visit[next.visit_type] ?? "möte";
  const article = kind === "besök" ? "ett besök" : `ett ${kind}`;
  const today = stockholmDate(new Date(next.starts_at)) === stockholmDate(now);
  const line = Date.parse(next.starts_at) <= now.getTime()
    ? `Ert ${kind} pågår nu, sedan kl. ${clock(next.starts_at)}.`
    : today ? `Du har ${article} med ${name} idag kl. ${clock(next.starts_at)}.`
    : `Ert nästa möte är ${article} ${dayText(next.starts_at)} kl. ${clock(next.starts_at)}.`;
  return { line, chip: { id: "meeting", label: today ? `Möte kl. ${clock(next.starts_at)}` : `Möte ${shortDay(next.starts_at)}`, tone: "calm", tab: "messages" } };
}

function sleepLine(c: Comparison): { line: string; chip?: BriefFocus } | null {
  if (c.current === null) return null;
  const minutes = c.current / 60;
  const band = minutes < sleepBand.low ? "under" : minutes > sleepBand.high ? "över" : "inom";
  let line = `Sömnen är i snitt ${hoursMinutes(minutes)} per natt de senaste 7 nätterna, ${band} rekommenderade 7–9 timmar`;
  if (comparable(c, 7)) {
    const diff = minutes - c.previous! / 60;
    if (Math.abs(diff) >= 10) line += ` (${diff > 0 ? "upp" : "ned"} ${hoursMinutes(Math.abs(diff))} mot de 7 nätterna innan)`;
  }
  line += c.coverage < 7 ? `. Data finns från ${c.coverage} av 7 nätter.` : ".";
  return { line, chip: band === "inom" ? undefined : { id: "sleep", label: band === "under" ? "Kort sömn" : "Lång sömn", tone: "warn", metric: "sleep" } };
}

function stepsLine(c: Comparison, kind: string): { line: string; chip?: BriefFocus } | null {
  if (c.current === null) return null;
  let line = `Stegen ligger på ${whole.format(c.current)} per dag`;
  let chip: BriefFocus | undefined;
  if (comparable(c, 7) && c.previous) {
    const pct = ((c.current - c.previous) / c.previous) * 100;
    line += Math.abs(pct) < 5 ? ", ungefär som veckan innan" : `, ${pct > 0 ? "upp" : "ned"} ${whole.format(Math.abs(pct))} % mot veckan innan`;
    if (pct <= -25) chip = { id: "steps", label: "Färre steg", tone: "warn", metric: kind };
  }
  return { line: line + ".", chip };
}

function activityLine(rows: TrendRow[], stepKind: string, today: string): { line: string; chip?: BriefFocus } | null {
  if (seriesFor(rows, "workout").length) {
    const synced = new Set(seriesFor(rows, stepKind).map((p) => p.day));
    const c = compare(rows, "workout", 7, { includesToday: false, zeroOn: synced }, today);
    if (!c.coverage) return null;
    const minutes = c.currentTotal;
    const share = Math.floor((minutes / weeklyActivityGoal) * 100);
    const line = minutes >= weeklyActivityGoal
      ? `Träningen var ${whole.format(minutes)} minuter senaste veckan, vilket når WHO:s rekommendation på ${weeklyActivityGoal} minuter.`
      : `Träningen var ${whole.format(minutes)} minuter senaste veckan, ${share} % av WHO:s rekommendation på ${weeklyActivityGoal} minuter.`;
    return { line, chip: minutes < weeklyActivityGoal / 2 ? { id: "activity", label: "Lite träning", tone: "calm", metric: "workout" } : undefined };
  }
  const energy = compare(rows, "active-energy", 7, { includesToday: false }, today);
  if (energy.current === null) return null;
  return { line: `Aktiv energi är i snitt ${whole.format(energy.current)} kcal per dag senaste veckan.` };
}

function restingPulseLine(rows: TrendRow[], today: string): { line: string; chip?: BriefFocus } | null {
  const c = compare(rows, "resting-heart-rate", 7, { includesToday: true }, today);
  if (!comparable(c, 7)) return null;
  const diff = c.current! - c.previous!;
  if (Math.abs(diff) < 5) return null;
  return {
    line: `Vilopulsen har ${diff > 0 ? "stigit" : "sjunkit"} till ${whole.format(c.current!)} slag/min från ${whole.format(c.previous!)} veckan innan.`,
    chip: diff > 0 ? { id: "pulse", label: "Högre vilopuls", tone: "warn", metric: "resting-heart-rate" } : undefined,
  };
}

/** The summary as sentences and the things worth going through in the call, most important first. */
export function buildPatientBrief(
  input: { patient: Pick<Patient, "display_name" | "identity_label" | "last_sync_at">; records: ClinicalRecord[] } & BriefData,
  now = new Date(),
): PatientBrief {
  const { patient, records, series, messages, meetings } = input;
  const name = firstName(patient.display_name);
  const age = ageFromIdentity(patient.identity_label, now);
  const today = stockholmDate(now);
  const lines: string[] = [];
  const focus: BriefFocus[] = [];
  let alert = false;
  const add = (part: { line: string; chip?: BriefFocus } | null) => {
    if (!part) return;
    lines.push(part.line);
    if (part.chip) focus.push(part.chip);
  };

  if (meetings) add(meetingLine(meetings, name, now));

  if (messages?.waiting) {
    add({ line: `${name} har ${plural(messages.waiting, "meddelande", "meddelanden")} som väntar på svar.`,
      chip: { id: "messages", label: "Väntar på svar", count: messages.waiting, tone: "warn", tab: "messages" } });
  }

  const labs = labScreening(records, now);
  if (labs.flags.length) {
    const named = labs.flags.slice(0, 3).map((f) =>
      `${f.name} ${decimal.format(f.value)}${f.unit ? " " + f.unit : ""} (${f.direction === "high" ? "högt" : "lågt"})`);
    const more = labs.flags.length - named.length;
    if (more) named.push(`${more} till`);
    const strong = labs.flags[0].severity >= 1;
    alert ||= strong;
    add({ line: `${plural(labs.flags.length, "provsvar ligger", "provsvar ligger")} utanför referens${labs.latestAt ? `, senast provtaget ${shortDay(labs.latestAt)}` : ""}: ${join(named)}.`,
      chip: { id: "lab", label: "Utanför referens", count: labs.flags.length, tone: strong ? "alert" : "warn", tab: "lab" } });
  } else if (labs.checked) {
    add({ line: `Alla senaste provsvar ligger inom referens${labs.latestAt ? `, senast provtaget ${shortDay(labs.latestAt)}` : ""}.` });
  }

  const cutoff = Date.parse(addDays(today, -30) + "T00:00:00Z");
  const current = (r: ClinicalRecord) => !r.superseded_at && !r.annulled_at;
  const imaging = records.filter((r) => r.kind === "imaging" && r.status === "published" && current(r) && Date.parse(r.payload.sampledAt) >= cutoff)
    .sort((a, b) => b.payload.sampledAt.localeCompare(a.payload.sampledAt));
  if (imaging.length) {
    add({ line: `Ny bilddiagnostik: ${join(imaging.slice(0, 2).map((r) => `${r.payload.title} (${shortDay(r.payload.sampledAt)})`))}${imaging.length > 2 ? ` och ${imaging.length - 2} till` : ""}.`,
      chip: { id: "imaging", label: "Ny bilddiagnostik", count: imaging.length, tone: "calm", tab: "imaging" } });
  }

  if (series) {
    const stepKind = seriesFor(series, "steps").length ? "steps" : "step-count";
    const sleep = compare(series, "sleep", 7, { includesToday: true }, today);
    add(sleepLine(sleep));
    add(stepsLine(compare(series, stepKind, 7, { includesToday: false }, today), stepKind));
    add(activityLine(series, stepKind, today));
    add(restingPulseLine(series, today));
  }

  // Fresh values in the data count as a sync too, so the summary never says both "no sync" and "last week's sleep".
  const synced = patient.last_sync_at ? Date.parse(patient.last_sync_at) : null;
  const newestDay = series?.reduce((max, r) => (r.day > max ? r.day : max), "") ?? "";
  if (synced === null) {
    if (series && !series.length) lines.push(`${name} har inte delat någon hälsodata från appen ännu.`);
  } else if (now.getTime() - synced > 3 * 86400000 && !(newestDay && newestDay >= addDays(today, -3))) {
    const days = Math.floor((now.getTime() - synced) / 86400000);
    add({ line: `Ingen hälsodata har synkats sedan ${shortDay(patient.last_sync_at!)}, för ${days} dagar sedan.`,
      chip: { id: "sync", label: "Ingen datasynk", tone: "calm", tab: "vitals" } });
  }

  const drafts = records.filter((r) => r.status === "draft" && current(r));
  if (drafts.length) {
    add({ line: `${plural(drafts.length, "utkast", "utkast")} är inte ${drafts.length === 1 ? "publicerat" : "publicerade"} till patientappen.`,
      chip: { id: "drafts", label: "Utkast", count: drafts.length, tone: "warn", tab: drafts[0].kind } });
  }

  const missing = [series === null && "mätvärdena", messages === null && "meddelandena", meetings === null && "bokningarna"]
    .filter((x): x is string => !!x);
  if (!lines.length && !missing.length) lines.push(`Inget avvikande att ta upp med ${name} just nu.`);
  if (missing.length) {
    const text = join(missing);
    lines.push(`${text[0].toUpperCase()}${text.slice(1)} kunde inte hämtas just nu och ingår inte i sammanfattningen.`);
  }
  const mood: Mood = alert ? "alert" : focus.filter((f) => f.tone !== "calm").length >= 3 ? "busy" : "calm";
  return {
    title: `Inför samtalet med ${name}`,
    subtitle: [patient.display_name, age === null ? null : `${age} år`].filter(Boolean).join(" · "),
    mood, lines, focus,
  };
}
