import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../src/lib/booking";
import type { ClinicalRecord, Observation } from "../src/lib/model";
import { ageFromIdentity, buildPatientBrief, firstName, type BriefData } from "../src/lib/patient-brief";
import type { TrendRow } from "../src/lib/vitals-trend";

// Friday 4 December 2026, 13:00 in Stockholm.
const now = new Date("2026-12-04T12:00:00Z");
const today = "2026-12-04";
const row = (kind: string, day: string, value: number): TrendRow => ({ kind, day, avg: value, min: value, max: value, sum: value, n: 1 });
const obs = (code: string, name: string, value: string, low: number | null, high: number | null, unit = "x"): Observation =>
  ({ code, name, value, comparator: "=", unit, referenceLow: low, referenceHigh: high, referenceText: "" }) as Observation;
const record = (id: string, kind: ClinicalRecord["kind"], sampledAt: string, extra: Partial<ClinicalRecord> = {},
  payload: Partial<ClinicalRecord["payload"]> = {}): ClinicalRecord => ({
  id, patient_id: "p", kind, status: "published", version: 1, revision: 1, replaces_id: null, superseded_at: null,
  published_at: sampledAt, created_at: sampledAt, correction_reason: null,
  payload: { title: "Prov", sampledAt, source: "Lab", comment: "", observations: [], ...payload }, ...extra,
});
const patient = { display_name: "Alex Testsson", identity_label: "9305235351", last_sync_at: "2026-12-04T09:28:00Z" };
const empty: BriefData = { series: [], messages: { count: 0, waiting: 0 }, meetings: [], at: now.toISOString() };

test("age comes from a Swedish personal or coordination number, never from a test label", () => {
  assert.equal(ageFromIdentity("9305235351", now), 33);
  assert.equal(ageFromIdentity("19930523-5351", now), 33);
  assert.equal(ageFromIdentity("930583-5351", now), 33, "coordination number: day plus 60");
  assert.equal(ageFromIdentity("931224-1234", now), 32, "birthday later this month");
  assert.equal(ageFromIdentity("251224+1234", now), 100, "a plus sign means born a century earlier");
  assert.equal(ageFromIdentity("TEST-0001", now), null);
  assert.equal(ageFromIdentity("930231-1234", now), null, "no 31 February");
  assert.equal(ageFromIdentity(null, now), null);
  assert.equal(firstName("Henrik Svensson (läkare)"), "Henrik");
});

test("a summary before the call: meeting, waiting messages, blood tests, sleep, steps, training and drafts", () => {
  const sleep = Array.from({ length: 7 }, (_, i) => row("sleep", addDays(today, -i), 6 * 3600));
  const steps = [
    ...Array.from({ length: 7 }, (_, i) => row("steps", addDays(today, -1 - i), 8800)),
    ...Array.from({ length: 7 }, (_, i) => row("steps", addDays(today, -8 - i), 5300)),
  ];
  const workout = [row("workout", addDays(today, -2), 62)];
  const records = [
    record("l1", "lab", "2026-11-20T08:00:00Z", {}, { observations: [obs("tsh", "TSH", "23", 0.4, 4, "mIE/L"), obs("ft4", "Fritt T4", "54", 10, 22, "pmol/L")] }),
    record("l2", "lab", "2026-11-23T08:00:00Z", {}, { observations: [obs("apob", "Apolipoprotein B", "55", 20, 40, "g/L"), obs("crea", "Kreatinin", "44", 45, 90, "µmol/L")] }),
    record("i1", "imaging", "2026-11-28T08:00:00Z", {}, { title: "DT thorax" }),
    record("i2", "imaging", "2026-09-01T08:00:00Z", {}, { title: "Gammal röntgen" }),
    record("d1", "vaccination", "2026-12-01T08:00:00Z", { status: "draft" }),
  ];
  const brief = buildPatientBrief({
    patient, records,
    series: [...sleep, ...steps, ...workout],
    messages: { count: 10, waiting: 2 },
    meetings: [
      { starts_at: "2026-11-30T09:00:00Z", ends_at: "2026-11-30T09:20:00Z", visit_type: "phone" },
      { starts_at: "2026-12-04T13:00:00Z", ends_at: "2026-12-04T13:20:00Z", visit_type: "video" },
    ],
    at: now.toISOString(),
  }, now);

  assert.equal(brief.title, "Inför samtalet med Alex");
  assert.equal(brief.subtitle, "Alex Testsson · 33 år");
  assert.equal(brief.mood, "alert", "TSH far above its interval");
  assert.deepEqual(brief.lines, [
    "Du har ett videosamtal med Alex idag kl. 14:00.",
    "Alex har 2 meddelanden som väntar på svar.",
    "4 provsvar ligger utanför referens, senast provtaget 23 nov: TSH 23 mIE/L (högt), Fritt T4 54 pmol/L (högt), Apolipoprotein B 55 g/L (högt) och 1 till.",
    "Ny bilddiagnostik: DT thorax (28 nov).",
    "Sömnen är i snitt 6 h per natt de senaste 7 nätterna, under rekommenderade 7–9 timmar.",
    "Stegen ligger på 8\u00a0800 per dag, upp 66 % mot veckan innan.",
    "Träningen var 62 minuter senaste veckan, 41 % av WHO:s rekommendation på 150 minuter.",
    "1 utkast är inte publicerat till patientappen.",
  ]);
  assert.deepEqual(brief.focus.map((f) => [f.id, f.count ?? null, f.tone, f.tab ?? f.metric]), [
    ["meeting", null, "calm", "messages"],
    ["messages", 2, "warn", "messages"],
    ["lab", 4, "alert", "lab"],
    ["imaging", 1, "calm", "imaging"],
    ["sleep", null, "warn", "sleep"],
    ["activity", null, "calm", "workout"],
    ["drafts", 1, "warn", "vaccination"],
  ]);
  assert.equal(brief.focus[0].label, "Möte kl. 14:00");
});

test("a later meeting, a meeting in progress, and the newest result only", () => {
  const later = buildPatientBrief({ patient, records: [], ...empty,
    meetings: [{ starts_at: "2026-12-09T09:40:00Z", ends_at: "2026-12-09T10:00:00Z", visit_type: "clinic" }] }, now);
  assert.equal(later.lines[0], "Ert nästa möte är ett besök ons 9 dec kl. 10:40.");
  assert.equal(later.focus[0].label, "Möte 9 dec");
  const ongoing = buildPatientBrief({ patient, records: [], ...empty,
    meetings: [{ starts_at: "2026-12-04T11:50:00Z", ends_at: "2026-12-04T12:10:00Z", visit_type: "phone" }] }, now);
  assert.equal(ongoing.lines[0], "Ert telefonsamtal pågår nu, sedan kl. 12:50.");
  const normal = buildPatientBrief({ patient, ...empty, records: [
    record("old", "lab", "2026-10-01T08:00:00Z", {}, { observations: [obs("tsh", "TSH", "9", 0.4, 4)] }),
    record("new", "lab", "2026-11-15T08:00:00Z", {}, { observations: [obs("tsh", "TSH", "3", 0.4, 4)] }),
  ] }, now);
  assert.deepEqual(normal.lines, ["Alla senaste provsvar ligger inom referens, senast provtaget 15 nov."]);
  assert.equal(normal.mood, "calm");
});

test("nothing to raise, data that could not be read, and a phone that stopped syncing", () => {
  const quiet = buildPatientBrief({ patient, records: [], ...empty }, now);
  assert.deepEqual(quiet.lines, ["Inget avvikande att ta upp med Alex just nu."]);
  assert.deepEqual(quiet.focus, []);

  const failed = buildPatientBrief({ patient, records: [], series: null, messages: null, meetings: [], at: now.toISOString() }, now);
  assert.deepEqual(failed.lines, ["Mätvärdena och meddelandena kunde inte hämtas just nu och ingår inte i sammanfattningen."],
    "a failed read is said, never reported as nothing to raise");

  const stale = buildPatientBrief({ patient: { ...patient, last_sync_at: "2026-11-27T08:00:00Z" }, records: [], ...empty }, now);
  assert.deepEqual(stale.lines, ["Ingen hälsodata har synkats sedan 27 nov, för 7 dagar sedan."]);
  assert.equal(stale.focus[0].tab, "vitals");
  const recent = buildPatientBrief({ patient: { ...patient, last_sync_at: "2026-11-17T08:00:00Z" }, records: [], ...empty,
    series: [row("weight", addDays(today, -1), 80)] }, now);
  assert.deepEqual(recent.lines, ["Inget avvikande att ta upp med Alex just nu."], "yesterday's values show the phone does sync");

  const never = buildPatientBrief({ patient: { ...patient, last_sync_at: null }, records: [], ...empty }, now);
  assert.deepEqual(never.lines, ["Alex har inte delat någon hälsodata från appen ännu."]);
});

test("a clear change in resting pulse is raised; small changes and sparse weeks are not", () => {
  const pulse = (current: number, previous: number) => [
    ...Array.from({ length: 7 }, (_, i) => row("resting-heart-rate", addDays(today, -i), current)),
    ...Array.from({ length: 7 }, (_, i) => row("resting-heart-rate", addDays(today, -7 - i), previous)),
  ];
  const up = buildPatientBrief({ patient, records: [], ...empty, series: pulse(68, 58) }, now);
  assert.deepEqual(up.lines, ["Vilopulsen har stigit till 68 slag/min från 58 veckan innan."]);
  assert.equal(up.focus[0].metric, "resting-heart-rate");
  const steady = buildPatientBrief({ patient, records: [], ...empty, series: pulse(60, 58) }, now);
  assert.deepEqual(steady.lines, ["Inget avvikande att ta upp med Alex just nu."]);
  const fewer = buildPatientBrief({ patient, records: [], ...empty,
    series: [...Array.from({ length: 3 }, (_, i) => row("steps", addDays(today, -1 - i), 4000))] }, now);
  assert.deepEqual(fewer.lines, ["Stegen ligger på 4\u00a0000 per dag."], "no change without a week to compare with");
  const sleepGap = buildPatientBrief({ patient, records: [], ...empty,
    series: [row("sleep", today, 8 * 3600), row("sleep", addDays(today, -1), 7.5 * 3600)] }, now);
  assert.deepEqual(sleepGap.lines, ["Sömnen är i snitt 7 h 45 min per natt de senaste 7 nätterna, inom rekommenderade 7–9 timmar. Data finns från 2 av 7 nätter."]);
});
