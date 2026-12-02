import { test } from "node:test";
import assert from "node:assert/strict";
import { DirectoryError, groupCareTeams, readOrganizationDirectory, teamCoverage } from "../src/lib/organization-directory";
import type { Member } from "../src/lib/administration";

const organizationId = "30000000-0000-4000-8000-000000000001";
const member = (id: number, role: Member["role"] = "doctor"): Member => ({
  user_id: String(id), display_name: `Person ${id}`, email: `person-${id}@example.invalid`,
  active: true, role, revision: 1,
});
function page(portal: string, offset: number, members: Member[], total: number) {
  return { members, memberPortal: portal, memberOffset: offset, memberTotal: total,
    memberLimit: 50, counts: { pending: 2 }, checkedAt: "2026-11-21T16:00:00Z" };
}

test("directory reads every page within the requested clinic and preserves dual roles", async () => {
  const calls: { memberPortal: string; memberOffset: number }[] = [];
  const signal = new AbortController().signal;
  const request: typeof fetch = async (url, init) => {
    assert.equal(url, "/api/admin");
    assert.equal(init?.signal, signal);
    assert.equal(init?.cache, "no-store");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.organizationId, organizationId);
    assert.equal(body.action, "overview");
    calls.push(body);
    if (body.memberPortal === "admin") return Response.json(page("admin", 0, [member(1, "admin")], 1));
    const roster = Array.from({ length: 57 }, (_, i) => member(i + 1));
    return Response.json(page("clinician", body.memberOffset, roster.slice(body.memberOffset, body.memberOffset + 50), roster.length));
  };
  const result = await readOrganizationDirectory(organizationId, signal, request);
  assert.equal(result.members.length, 58);
  assert.equal(result.members.filter((m) => m.user_id === "1").length, 2);
  assert.equal(result.pending, 2);
  assert.deepEqual(calls.map((c) => `${c.memberPortal}:${c.memberOffset}`).sort(), ["admin:0", "clinician:0", "clinician:50"]);
});

test("a later page denial fails the entire directory instead of returning partial staff", async () => {
  const request: typeof fetch = async (_url, init) => {
    const { memberPortal, memberOffset } = JSON.parse(String(init?.body));
    if (memberPortal === "admin") return Response.json(page("admin", 0, [], 0));
    if (memberOffset) return Response.json({ error: "Åtkomst nekad" }, { status: 403 });
    return Response.json(page("clinician", 0, Array.from({ length: 50 }, (_, i) => member(i)), 57));
  };
  await assert.rejects(readOrganizationDirectory(organizationId, new AbortController().signal, request), (error: unknown) => error instanceof DirectoryError && error.status === 403);
});

test("a mismatched portal or repeated cursor is rejected", async () => {
  const request: typeof fetch = async () => Response.json(page("other-clinic", 0, [member(1)], 1));
  await assert.rejects(readOrganizationDirectory(organizationId, new AbortController().signal, request), /Personaluppgifterna/);
});

test("an empty middle page cannot silently omit people or loop", async () => {
  const request: typeof fetch = async (_url, init) => {
    const { memberPortal, memberOffset } = JSON.parse(String(init?.body));
    return Response.json(page(memberPortal, memberOffset, [], memberPortal === "admin" ? 0 : 80));
  };
  await assert.rejects(readOrganizationDirectory(organizationId, new AbortController().signal, request), /ändrades under hämtningen/);
});

test("nurses only appear below their explicitly assigned active doctor", () => {
  const doctor = member(1);
  const nurse = { ...member(2, "nurse"), doctor_id: "1", patient_count: 4 };
  const otherNurse = { ...member(3, "nurse"), doctor_id: null, patient_count: 1 };
  const groups = groupCareTeams([doctor, nurse, otherNurse]);
  assert.deepEqual(groups.teams[0].nurses.map((n) => n.user_id), ["2"]);
  assert.deepEqual(groups.unassigned.map((n) => n.user_id), ["3"]);
  assert.equal(groups.teams[0].nurses[0].patient_count, 4);
});

test("unavailable doctors and inactive nurses cannot create a misleading team", () => {
  const doctor = { ...member(1), active: false };
  const nurses = [
    { ...member(2, "nurse"), doctor_id: "1" },
    { ...member(3, "nurse"), doctor_id: "missing" },
    { ...member(4, "nurse"), doctor_id: "5", active: false },
  ];
  const groups = groupCareTeams([doctor, member(5), ...nurses]);
  assert.ok(groups.teams.every((team) => team.nurses.length === 0));
  assert.equal(groups.unassigned.length, 3);
});
test("nurses, psychologists and medical secretaries all work in a doctor's team", () => {
  const doctor = member(1);
  const team = [member(2, "nurse"), member(3, "psychologist"), member(4, "secretary")].map((m) => ({ ...m, doctor_id: doctor.user_id }));
  const loose = { ...member(5, "psychologist"), doctor_id: null };
  const groups = groupCareTeams([doctor, ...team, loose, member(6, "admin")]);
  assert.deepEqual(groups.teams[0].nurses.map((m) => m.role).sort(), ["nurse", "psychologist", "secretary"]);
  assert.deepEqual(groups.unassigned.map((m) => m.user_id), [loose.user_id]);
  assert.equal(groups.administrators.length, 1);
});

test("team coverage counts every team role once and never more people than there are", () => {
  const doctor = member(1);
  const inTeam = (id: number, role: Member["role"], extra: Partial<Member> = {}): Member => ({ ...member(id, role), doctor_id: "1", ...extra });
  assert.deepEqual(teamCoverage([doctor, inTeam(2, "nurse"), inTeam(3, "psychologist"), inTeam(4, "secretary")]), { total: 3, inTeam: 3 });
  assert.deepEqual(teamCoverage([doctor, inTeam(2, "nurse"), inTeam(3, "nurse", { doctor_id: null }), inTeam(4, "nurse", { active: false })]), { total: 2, inTeam: 1 });
  assert.deepEqual(teamCoverage([{ ...doctor, active: false }, inTeam(2, "nurse")]), { total: 1, inTeam: 0 });
});
