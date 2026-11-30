import { addDays, stockholmDate } from "./booking";
import { displayStatus, type ClinicalRecord } from "./model";
import { seriesFor, summarize, type TrendRow } from "./vitals-trend";

export const comparisonDays = 30;
export const minimumComparisonDays = 21;

const measures = [
  { kind: "sleep", title: "Registrerad sömn", divisor: 60, unit: "min/natt", increase: "längre", decrease: "kortare",
    /** 1: more is good (longer sleep), -1: less is good. */
    goodDirection: 1,
    question: "Hur har sömnvanor och upplevd återhämtning förändrats under perioden?" },
  { kind: "steps", title: "Steg per dag", divisor: 1, unit: "steg/dag", increase: "fler", decrease: "färre",
    goodDirection: 1,
    question: "Vad har påverkat vardagsrörelsen och vilket aktivitetsmål känns möjligt för patienten?" },
  { kind: "resting-heart-rate", title: "Vilopuls", divisor: 1, unit: "slag/min", increase: "högre", decrease: "lägre",
    goodDirection: -1,
    question: "Har symtom, återhämtning eller sättet att mäta vilopulsen förändrats?" },
] as const;

export type SummaryTone = "good" | "watch" | "steady" | null;

export function patientTrends(rows: TrendRow[], today = stockholmDate()) {
  const priorStart = addDays(today, -comparisonDays * 2);
  const recentStart = addDays(today, -comparisonDays);
  const recentEnd = addDays(today, -1);
  const priorEnd = addDays(recentStart, -1);
  const metrics = measures.map((measure) => {
    const points = seriesFor(rows, measure.kind);
    const previous = summarize(points.filter(({ day }) => day >= priorStart && day <= priorEnd));
    const recent = summarize(points.filter(({ day }) => day >= recentStart && day <= recentEnd));
    const hasCoverage = recent && previous && recent.days >= minimumComparisonDays && previous.days >= minimumComparisonDays;
    const stale = !!recent && recent.latest.day < addDays(today, -7);
    const difference = hasCoverage && !stale ? Math.round(recent.avg / measure.divisor) - Math.round(previous.avg / measure.divisor) : null;
    const tone: SummaryTone = difference === null ? null : difference === 0 ? "steady"
      : Math.sign(difference) === measure.goodDirection ? "good" : "watch";
    // A compact trend for the sparkline: one point per day across both windows, missing days left as gaps.
    const sparkline = points.filter(({ day }) => day >= priorStart && day <= recentEnd).map((point) => point.value / measure.divisor);
    return { ...measure, recent, previous, difference, stale, tone, sparkline };
  });
  return { priorStart, priorEnd, recentStart, recentEnd, metrics };
}

export function recentLabSummary(records: ClinicalRecord[], now = new Date()) {
  const since = addDays(stockholmDate(now), -comparisonDays + 1);
  const published = records.filter((record) =>
    record.kind === "lab" && record.status === "published" && !record.superseded_at && !record.annulled_at
      && Date.parse(record.payload.sampledAt) <= now.getTime() && stockholmDate(new Date(record.payload.sampledAt)) >= since
  ).sort((a, b) => Date.parse(b.payload.sampledAt) - Date.parse(a.payload.sampledAt)
      || Date.parse(b.published_at ?? b.created_at) - Date.parse(a.published_at ?? a.created_at));
  const seen = new Set<string>();
  let comparableResults = 0;
  const deviations = published.flatMap((record) => (record.payload.observations ?? []).flatMap((observation) => {
    // Older reports can use a shared custom code for different analyses.
    const code = String(observation.code);
    const key = code === "custom" ? `custom:${observation.name.trim().toLocaleLowerCase("sv-SE")}` : code;
    if (seen.has(key)) return [];
    seen.add(key);
    const status = displayStatus(observation);
    if (status !== "Mätt") comparableResults++;
    return status === "Utanför intervall" ? [{ observation, record, key }] : [];
  }));
  return { comparableResults, deviations };
}
