import { test } from "node:test";
import assert from "node:assert/strict";
import { nightDates, nightLong, nightShort, nightStart, nightTiny } from "../src/lib/nights";

test("a night is named by the evening it starts and the morning it ends, never as 'i natt'", () => {
  // Sleep from Friday 00:48 to 08:32 is stored on Friday 4 December: the night between Thursday and Friday.
  assert.equal(nightStart("2026-12-04"), "2026-12-03");
  assert.equal(nightShort("2026-12-04"), "tors–fre");
  assert.equal(nightTiny("2026-12-04"), "to–fr");
  assert.equal(nightDates("2026-12-04"), "3–4 dec");
  assert.equal(nightLong("2026-12-04"), "tors 3–fre 4 dec");
  assert.equal(nightShort("2026-11-30"), "sön–mån");
  assert.equal(nightTiny("2026-11-30"), "sö–må");
});

test("a night across a month or a year names both months", () => {
  assert.equal(nightDates("2026-12-01"), "30 nov–1 dec");
  assert.equal(nightLong("2026-12-01"), "mån 30 nov–tis 1 dec");
  assert.equal(nightLong("2027-01-01"), "tors 31 dec–fre 1 jan");
});
