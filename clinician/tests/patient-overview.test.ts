import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../src/lib/booking";
import type { ClinicalRecord, Observation } from "../src/lib/model";
import { comparable, compare, labScreening, linearTrend, moreIsBetter, sleepTone } from "../src/lib/patient-overview";
import type { TrendRow } from "../src/lib/vitals-trend";

const today = "2026-12-01";
const row = (kind: string, day: string, sum: number): TrendRow => ({ kind, day, avg: sum, min: sum, max: sum, sum, n: 1 });

test("steps end yesterday while a night of sleep counts on the day the patient wakes up", () => {
  const rows = [row("steps", today, 300), row("steps", "2026-11-30", 8000), row("sleep", today, 25200)];
  const steps = compare(rows, "steps", 7, { includesToday: false }, today);
  assert.equal(steps.days.at(-1)!.day, "2026-11-30");
  assert.equal(steps.days[0].day, "2026-11-24");
  assert.equal(steps.days[0].prevDay, "2026-11-17");
  assert.equal(steps.current, 8000, "today's unfinished steps are left out");
  const sleep = compare(rows, "sleep", 7, { includesToday: true }, today);
  assert.equal(sleep.days.at(-1)!.value, 25200, "last night is shown");
});

test("missing days stay empty and never pull the average down; training rest days count as zero only when synced", () => {
  const rows = [row("steps", "2026-11-30", 6000), row("steps", "2026-11-28", 9000), row("workout", "2026-11-28", 40)];
  const steps = compare(rows, "steps", 7, { includesToday: false }, today);
  assert.equal(steps.current, 7500);
  assert.equal(steps.coverage, 2);
  assert.equal(steps.days.filter((d) => d.value === null).length, 5);
  const synced = new Set(["2026-11-30", "2026-11-28"]);
  const workout = compare(rows, "workout", 7, { includesToday: false, zeroOn: synced }, today);
  assert.equal(workout.days.find((d) => d.day === "2026-11-30")!.value, 0, "a synced day without training is a rest day");
  assert.equal(workout.days.find((d) => d.day === "2026-11-29")!.value, null, "an unsynced day is unknown");
  assert.equal(workout.currentTotal, 40);
});

test("the trend line is fitted over both periods and drawn across the current one", () => {
  const rising = linearTrend([0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 1000 + x * 100 })), 3, 6)!;
  assert.equal(Math.round(rising.start), 1300);
  assert.equal(Math.round(rising.end), 1600);
  assert.equal(linearTrend([{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 }], 0, 6), null, "needs four days");
  const rows = Array.from({ length: 14 }, (_, i) => row("steps", addDays("2026-11-17", i), 9000 - i * 200));
  const c = compare(rows, "steps", 7, { includesToday: false }, today);
  assert.ok(c.trend!.end < c.trend!.start, "falling steps give a falling line");
  assert.equal(Math.round(c.trend!.start), 9000 - 7 * 200, "starts where the fit meets the first current day");
  // A training week of rest days and long sessions: more minutes than the week before, so the line rises.
  const training = [0, 20, 0, 30, 0, 25, 0, 60, 0, 45, 0, 70, 30, 0].map((m, i) => row("workout", addDays("2026-11-17", i), m));
  const t = compare(training, "workout", 7, { includesToday: false }, today);
  assert.ok(t.currentTotal > t.previousTotal && t.trend!.end > t.trend!.start);
});

test("a change is only judged when both periods cover at least half their days", () => {
  const rows = [
    ...Array.from({ length: 4 }, (_, i) => row("steps", addDays("2026-11-27", i), 8000)),
    ...Array.from({ length: 3 }, (_, i) => row("steps", addDays("2026-11-20", i), 6000)),
  ];
  const c = compare(rows, "steps", 7, { includesToday: false }, today);
  assert.equal(c.coverage, 4);
  assert.equal(c.previousCoverage, 3);
  assert.equal(comparable(c, 7), false);
  const more = compare([...rows, row("steps", "2026-11-17", 6000)], "steps", 7, { includesToday: false }, today);
  assert.equal(comparable(more, 7), true);
});

test("more steps or training is better; small changes are steady", () => {
  assert.equal(moreIsBetter(8000, 7000), "good");
  assert.equal(moreIsBetter(6000, 7000), "watch");
  assert.equal(moreIsBetter(7200, 7000), "steady");
  assert.equal(moreIsBetter(30, 0), "good");
});

test("sleep is better when it moves toward 7–9 hours, worse when it moves away", () => {
  assert.equal(sleepTone(400, 370), "good", "short sleep getting longer");
  assert.equal(sleepTone(392, 425), "watch", "dropping below seven hours");
  assert.equal(sleepTone(560, 600), "good", "long sleep getting shorter");
  assert.equal(sleepTone(480, 450), "steady", "inside the band either way");
  assert.equal(sleepTone(395, 400), "steady", "under ten minutes");
});

const obs = (code: string, value: string, low: number | null, high: number | null, name = code): Observation =>
  ({ code, name, value, comparator: "=", unit: "x", referenceLow: low, referenceHigh: high, referenceText: "" }) as Observation;
const lab = (id: string, sampledAt: string, observations: Observation[], extra: Partial<ClinicalRecord> = {}): ClinicalRecord => ({
  id, patient_id: "p", kind: "lab", status: "published", version: 1, revision: 1, replaces_id: null, superseded_at: null,
  published_at: sampledAt, created_at: sampledAt, correction_reason: null,
  payload: { title: "Prov", sampledAt, source: "Lab", comment: "", observations }, ...extra,
});

test("lab screening keeps only the newest result of each analysis that is outside its interval, most deviating first", () => {
  const records = [
    lab("old", "2026-10-01T08:00:00Z", [obs("tsh", "9", 0.4, 4), obs("alt", "2", 0.15, 0.75)]),
    lab("new", "2026-11-15T08:00:00Z", [obs("tsh", "3", 0.4, 4), obs("free-t4", "9", 12, 22), obs("ldl", "3.6", null, 3)]),
    lab("draft", "2026-11-20T08:00:00Z", [obs("hemoglobin", "80", 117, 153)], { status: "draft" }),
    lab("superseded", "2026-11-18T08:00:00Z", [obs("hba1c", "80", 27, 42)], { superseded_at: "2026-11-19T08:00:00Z" }),
  ];
  const { flags, checked, latestAt } = labScreening(records, new Date("2026-12-01T12:00:00Z"));
  assert.deepEqual(flags.map((f) => f.key), ["alt", "free-t4", "ldl"], "a TSH that is normal again is not flagged");
  assert.equal(flags[0].direction, "high");
  assert.equal(flags[1].direction, "low");
  assert.equal(checked, 4);
  assert.equal(latestAt, "2026-11-15T08:00:00Z");
  assert.deepEqual(labScreening([], new Date()).flags, []);
});
