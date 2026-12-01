import { addDays, stockholmDate } from "./booking";
import { displayStatus, type ClinicalRecord } from "./model";
import { seriesFor, type TrendRow } from "./vitals-trend";

export type Period = 7 | 30;
export type Tone = "good" | "watch" | "steady";

/** Two full periods back from today, plus today itself. */
export const overviewTrendDays = 61;

/** One day of the current period beside the same position in the period before it. */
export type DayPair = { day: string; value: number | null; prevDay: string; prev: number | null };

export type Comparison = {
  days: DayPair[];
  /** Mean per day with data. */
  current: number | null;
  previous: number | null;
  /** Sum over the period, for totals such as training minutes. */
  currentTotal: number;
  previousTotal: number;
  coverage: number;
  previousCoverage: number;
  /**
   * Least-squares line through both periods, drawn across the current one as its value on the first and last day.
   * Fitting both keeps a bursty week (training on some days, rest on others) from tipping the line on its own.
   */
  trend: { start: number; end: number } | null;
};

type Options = {
  /** A night is complete once the patient wakes up; a day's steps or training are not complete until midnight. */
  includesToday: boolean;
  /** Days on which a zero is a real value (no training that day), rather than missing data. */
  zeroOn?: Set<string>;
};

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;

export function linearTrend(points: { x: number; y: number }[], from: number, to: number) {
  if (points.length < 4) return null;
  const mx = mean(points.map((p) => p.x)), my = mean(points.map((p) => p.y));
  const sxx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx;
  const at = (x: number) => Math.max(0, my + slope * (x - mx));
  return { start: at(from), end: at(to) };
}

/**
 * The current period of a metric beside the period right before it, day by day, so the chart can draw both in the
 * same plot. Days without data stay null; they never pull an average down.
 */
export function compare(rows: TrendRow[], kind: string, period: Period, options: Options, today = stockholmDate()): Comparison {
  const end = options.includesToday ? today : addDays(today, -1);
  const start = addDays(end, -(period - 1));
  const prevStart = addDays(start, -period);
  const values = new Map(seriesFor(rows, kind).map((p) => [p.day, p.value]));
  const read = (day: string) => values.get(day) ?? (options.zeroOn?.has(day) ? 0 : null);
  const days = Array.from({ length: period }, (_, i) => {
    const day = addDays(start, i), prevDay = addDays(prevStart, i);
    return { day, value: read(day), prevDay, prev: read(prevDay) };
  });
  const current = days.flatMap((d) => (d.value === null ? [] : [d.value]));
  const previous = days.flatMap((d) => (d.prev === null ? [] : [d.prev]));
  return {
    days,
    current: current.length ? mean(current) : null,
    previous: previous.length ? mean(previous) : null,
    currentTotal: current.reduce((s, v) => s + v, 0),
    previousTotal: previous.reduce((s, v) => s + v, 0),
    coverage: current.length,
    previousCoverage: previous.length,
    trend: linearTrend(days.flatMap((d, i) => [
      ...(d.prev === null ? [] : [{ x: i, y: d.prev }]),
      ...(d.value === null ? [] : [{ x: period + i, y: d.value }]),
    ]), period, 2 * period - 1),
  };
}

/** Both periods need data on at least half their days before a change is called better or worse. */
export function comparable(c: Comparison, period: Period) {
  const needed = Math.ceil(period / 2);
  return c.current !== null && c.previous !== null && c.coverage >= needed && c.previousCoverage >= needed;
}

/** More is better (steps, training): within 5 % is steady. */
export function moreIsBetter(current: number, previous: number): Tone {
  if (previous === 0) return current > 0 ? "good" : "steady";
  const change = (current - previous) / previous;
  return Math.abs(change) < 0.05 ? "steady" : change > 0 ? "good" : "watch";
}

/** Recommended adult sleep, in minutes per night. */
export const sleepBand = { low: 7 * 60, high: 9 * 60 };

/** Sleep is better when it moves toward 7–9 hours, worse when it moves away; ten minutes either way is steady. */
export function sleepTone(currentMinutes: number, previousMinutes: number): Tone {
  if (Math.abs(currentMinutes - previousMinutes) < 10) return "steady";
  const distance = (m: number) => (m < sleepBand.low ? sleepBand.low - m : m > sleepBand.high ? m - sleepBand.high : 0);
  const now = distance(currentMinutes), before = distance(previousMinutes);
  return now < before ? "good" : now > before ? "watch" : "steady";
}

/** WHO: at least 150 minutes of moderate physical activity a week. */
export const weeklyActivityGoal = 150;

export type LabFlag = {
  key: string;
  name: string;
  value: number;
  unit: string;
  low: number | null;
  high: number | null;
  direction: "high" | "low";
  sampledAt: string;
  /** How far outside the reference interval, relative to its width; sorts the most deviating first. */
  severity: number;
};

/**
 * The newest result of every analysis the patient has, keeping only those outside their reference interval.
 * An analysis that was abnormal before but normal in its newest sample is not flagged.
 */
export function labScreening(records: ClinicalRecord[], now = new Date()) {
  const current = records.filter((r) => r.kind === "lab" && r.status === "published" && !r.superseded_at && !r.annulled_at
    && Date.parse(r.payload.sampledAt) <= now.getTime())
    .sort((a, b) => Date.parse(b.payload.sampledAt) - Date.parse(a.payload.sampledAt)
      || Date.parse(b.published_at ?? b.created_at) - Date.parse(a.published_at ?? a.created_at));
  const seen = new Set<string>();
  let checked = 0;
  const flags: LabFlag[] = [];
  for (const record of current) for (const o of record.payload.observations ?? []) {
    // Older reports can use a shared custom code for different analyses.
    const code = String(o.code);
    const key = code === "custom" ? `custom:${o.name.trim().toLocaleLowerCase("sv-SE")}` : code;
    if (seen.has(key)) continue;
    seen.add(key);
    const status = displayStatus(o);
    if (status === "Mätt") continue;
    checked++;
    if (status !== "Utanför intervall") continue;
    const value = Number(o.value), low = o.referenceLow, high = o.referenceHigh;
    const direction = high !== null && value > high ? "high" : "low";
    const width = low !== null && high !== null && high > low ? high - low : Math.abs((direction === "high" ? high : low) ?? 1) || 1;
    const outside = direction === "high" ? value - high! : low! - value;
    flags.push({ key, name: o.name, value, unit: o.unit, low, high, direction, sampledAt: record.payload.sampledAt, severity: outside / width });
  }
  flags.sort((a, b) => b.severity - a.severity);
  return { flags, checked, latestAt: current[0]?.payload.sampledAt ?? null };
}
