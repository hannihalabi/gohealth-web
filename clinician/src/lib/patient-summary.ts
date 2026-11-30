import { addDays, stockholmDate } from "./booking";
import { displayStatus, type ClinicalRecord } from "./model";
import { seriesFor, summarize, type TrendRow } from "./vitals-trend";

export const comparisonDays = 30;
export const minimumComparisonDays = 21;

type Measure = {
  kind: string;
  title: string;
  divisor: number;
  unit: string;
  /** 1: more is good, -1: less is good, null: no settled direction — reported, never coloured good or watch. */
  goodDirection: 1 | -1 | null;
  question: string;
};

// Every shared measurement the assistant can review, in the order it breaks ties when filling the overview.
// Raw and sub-interval duplicates (step-count, sleep-awake, sleep-in-bed) are left to the full Vitalparametrar view;
// titles and units match that view so a metric reads the same wherever the clinician sees it.
const measures: Measure[] = [
  { kind: "resting-heart-rate", title: "Vilopuls", divisor: 1, unit: "slag/min", goodDirection: -1,
    question: "Har symtom, återhämtning eller sättet att mäta vilopulsen förändrats?" },
  { kind: "sleep", title: "Registrerad sömn", divisor: 60, unit: "min/natt", goodDirection: 1,
    question: "Hur har sömnvanor och upplevd återhämtning förändrats under perioden?" },
  { kind: "steps", title: "Steg per dag", divisor: 1, unit: "steg/dag", goodDirection: 1,
    question: "Vad har påverkat vardagsrörelsen och vilket aktivitetsmål känns möjligt för patienten?" },
  { kind: "oxygen", title: "Syremättnad", divisor: 1, unit: "%", goodDirection: 1,
    question: "Har andning eller eventuella luftvägsbesvär förändrats?" },
  { kind: "hrv", title: "HRV (SDNN)", divisor: 1, unit: "ms", goodDirection: 1,
    question: "Har stressnivå, sömnkvalitet eller återhämtning förändrats?" },
  { kind: "vo2-max", title: "VO₂ max", divisor: 1, unit: "ml/kg/min", goodDirection: 1,
    question: "Har konditionen eller träningsmängden förändrats?" },
  { kind: "weight", title: "Vikt", divisor: 1, unit: "kg", goodDirection: null,
    question: "Är viktförändringen avsedd, och behöver den följas upp?" },
];

export type SummaryTone = "good" | "watch" | "steady" | null;

function trendFor(rows: TrendRow[], measure: Measure, today: string) {
  const priorStart = addDays(today, -comparisonDays * 2);
  const recentStart = addDays(today, -comparisonDays);
  const recentEnd = addDays(today, -1);
  const priorEnd = addDays(recentStart, -1);
  const points = seriesFor(rows, measure.kind);
  const previous = summarize(points.filter(({ day }) => day >= priorStart && day <= priorEnd));
  const recent = summarize(points.filter(({ day }) => day >= recentStart && day <= recentEnd));
  const hasCoverage = recent && previous && recent.days >= minimumComparisonDays && previous.days >= minimumComparisonDays;
  const stale = !!recent && recent.latest.day < addDays(today, -7);
  const difference = hasCoverage && !stale ? Math.round(recent.avg / measure.divisor) - Math.round(previous.avg / measure.divisor) : null;
  const tone: SummaryTone = difference === null ? null : difference === 0 || measure.goodDirection === null ? "steady"
    : Math.sign(difference) === measure.goodDirection ? "good" : "watch";
  // A compact trend for the sparkline: one point per day across both windows, missing days left as gaps.
  const sparkline = points.filter(({ day }) => day >= priorStart && day <= recentEnd).map((point) => point.value / measure.divisor);
  return { ...measure, recent, previous, difference, stale, tone, sparkline };
}

export type Metric = ReturnType<typeof trendFor>;

/**
 * Reviews every measurement the patient has shared and keeps the ones worth a clinician's attention: a metric
 * trending somewhere good or watch always makes the cut; the steadiest-looking ones fill the rest, up to a minimum
 * of three and a maximum of five, so the overview stays short without hiding that more was actually checked.
 */
export function patientTrends(rows: TrendRow[], today = stockholmDate()) {
  const priorStart = addDays(today, -comparisonDays * 2);
  const recentStart = addDays(today, -comparisonDays);
  const recentEnd = addDays(today, -1);
  const priorEnd = addDays(recentStart, -1);
  const all = measures.map((measure) => trendFor(rows, measure, today));
  const shared = all.filter((metric) => metric.recent !== null);
  const flagged = shared.filter((metric) => metric.tone === "good" || metric.tone === "watch");
  const steady = shared.filter((metric) => metric.tone !== "good" && metric.tone !== "watch");
  const metrics = [...flagged, ...steady.slice(0, Math.max(0, 3 - flagged.length))].slice(0, 5);
  return { priorStart, priorEnd, recentStart, recentEnd, metrics, sharedCount: shared.length };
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
