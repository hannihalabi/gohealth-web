import assert from "node:assert/strict";
import test from "node:test";
import { addDays } from "../src/lib/booking";
import type { ClinicalRecord, Observation } from "../src/lib/model";
import { patientTrends, recentLabSummary } from "../src/lib/patient-summary";
import type { TrendRow } from "../src/lib/vitals-trend";

const today = "2026-11-30";
const row = (day: string, value: number, kind = "steps"): TrendRow =>
  ({ kind, day, avg: value, sum: value, n: 1, min: value, max: value, days: 1 });

test("summary compares completed Swedish dates with equal windows and excludes raw steps and today", () => {
  const values = Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), i < 30 ? 4000 : 5500));
  const result = patientTrends([
    ...values, row(today, 90000), row("2026-11-01", 100000, "raw.steps"),
    ...values.map((v) => row(v.day, v.day < "2026-10-31" ? 7 * 3600 : 7.5 * 3600, "sleep")),
  ], today);
  assert.deepEqual([result.priorStart, result.priorEnd, result.recentStart, result.recentEnd], ["2026-10-01", "2026-10-30", "2026-10-31", "2026-11-29"]);
  const steps = result.metrics.find((m) => m.kind === "steps")!;
  assert.equal(steps.difference, 1500);
  assert.equal(steps.recent?.days, 30);
  assert.equal(steps.tone, "good");
  assert.equal(result.metrics.find((m) => m.kind === "sleep")?.difference, 30);
});

test("tone follows whether the direction is good for that metric", () => {
  const values = Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), i < 30 ? 6000 : 4000, "steps"))
    .concat(Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), i < 30 ? 65 : 55, "resting-heart-rate")));
  const result = patientTrends(values, today);
  // Fewer steps than before is a watch; a lower resting heart rate is good.
  assert.equal(result.metrics.find((m) => m.kind === "steps")?.tone, "watch");
  assert.equal(result.metrics.find((m) => m.kind === "resting-heart-rate")?.tone, "good");
  const unchanged = patientTrends(Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), 5000)), today);
  assert.equal(unchanged.metrics.find((m) => m.kind === "steps")?.tone, "steady");
  assert.equal(unchanged.metrics.find((m) => m.kind === "steps")?.sparkline.length, 60);
});

test("old or sparse records suppress a directional comparison", () => {
  const start = "2026-10-01";
  const values = Array.from({ length: 52 }, (_, i) => row(addDays(start, i), i < 30 ? 3000 : 9000));
  const measure = (rows: TrendRow[]) => patientTrends(rows, today).metrics.find((m) => m.kind === "steps")!;
  assert.equal(measure(values).stale, true);
  assert.equal(measure(values).difference, null);
  const sparse = [...values.slice(0, 40), row("2026-11-29", 8000)];
  assert.equal(measure(sparse).stale, false);
  assert.equal(measure(sparse).difference, null);
  // An unrelated kind never counts as steps: with no real steps data at all, the metric is left out entirely.
  assert.equal(patientTrends([row("2026-11-29", 5000, "raw.steps")], today).metrics.find((m) => m.kind === "steps"), undefined);
});

test("the overview reviews every shared measurement and fills up to three with the steadiest, in review order", () => {
  const level = (kind: string, value: number) => Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), value, kind));
  // Steps improve (good), resting heart rate worsens (watch); HRV and oxygen stay flat (steady, unflagged).
  const rows = [
    ...level("steps", 6000).map((r, i) => (i >= 30 ? { ...r, value: 8000 } : r)),
    ...level("resting-heart-rate", 60).map((r, i) => (i >= 30 ? { ...r, value: 70 } : r)),
    ...level("hrv", 50), ...level("oxygen", 97),
  ];
  const result = patientTrends(rows, today);
  assert.equal(result.sharedCount, 4, "every one of the four synced kinds was reviewed");
  const kinds = result.metrics.map((m) => m.kind);
  assert.ok(kinds.includes("steps") && kinds.includes("resting-heart-rate"), "both flagged metrics are always shown");
  assert.equal(result.metrics.length, 3, "fills up to the minimum of three, not every steady kind");
  assert.equal(kinds[2], "oxygen", "oxygen is reviewed ahead of HRV as filler");
  assert.equal(patientTrends([], today).sharedCount, 0);
  assert.deepEqual(patientTrends([], today).metrics, []);
});

test("weight is reported but never judged good or watch", () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(addDays(today, i - 60), i < 30 ? 90 : 70, "weight"));
  const metric = patientTrends(rows, today).metrics.find((m) => m.kind === "weight");
  assert.equal(metric?.tone, "steady");
  assert.notEqual(metric?.difference, 0);
});

test("lab summary uses the latest eligible result in each analysis and retains its source", () => {
  const obs = (code: Observation["code"] | "custom", name: string, value: string): Observation =>
    ({ code: code as Observation["code"], name, value, comparator: "=", unit: "g/L", referenceLow: 20, referenceHigh: 40, referenceText: "" });
  const result = (date: string, observations: Observation[], fields?: Partial<ClinicalRecord>): ClinicalRecord => ({
    id: date, patient_id: "fixture", kind: "lab", status: "published", version: 1, revision: 1, replaces_id: null,
    superseded_at: null, published_at: date, created_at: date, correction_reason: null,
    payload: { title: "Test", sampledAt: date, source: "Fiktivt laboratorium", comment: "", observations }, ...fields,
  });
  const list = [
    result("2026-11-05T10:00:00Z", [obs("hemoglobin", "Hemoglobin", "90")]),
    result("2026-11-22T10:00:00Z", [obs("hemoglobin", "Hemoglobin", "30"), obs("custom", "Analys A", "45")]),
    result("2026-11-24T10:00:00Z", [obs("custom", "Analys B", "10")]),
    result("2026-11-26T10:00:00Z", [obs("custom", "Analys A", "30")], { status: "draft" }),
    result("2026-11-27T10:00:00Z", [obs("custom", "Analys B", "30")], { annulled_at: "2026-11-28" }),
  ];
  const labs = recentLabSummary(list, new Date("2026-11-30T12:00:00Z"));
  assert.equal(labs.comparableResults, 3);
  assert.deepEqual(labs.deviations.map(({ observation }) => observation.name), ["Analys B", "Analys A"]);
  assert.equal(labs.deviations[0].record.payload.source, "Fiktivt laboratorium");
});
