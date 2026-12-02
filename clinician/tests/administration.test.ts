import { test } from "node:test";
import assert from "node:assert/strict";
import {
  administrationCommand,
  invitationState,
  patientTotals,
  portalSessionReady,
  type AdministrationData,
  type Invitation,
} from "../src/lib/administration";
const organizationId = "30000000-0000-4000-8000-000000000001";
test("only password-authenticated sessions can skip MFA under the beta policy", () => {
  assert.equal(portalSessionReady({ aal: "aal2" }), true);
  assert.equal(portalSessionReady({ aal: "aal1", password_session: true }), false);
  assert.equal(portalSessionReady({ aal: "aal1", mfa_required: true, password_session: true }), false);
  assert.equal(portalSessionReady({ aal: "aal1", mfa_required: false }), false);
  assert.equal(portalSessionReady({ aal: "aal1", mfa_required: false, password_session: false }), false);
  assert.equal(portalSessionReady({ aal: "aal1", mfa_required: false, password_session: true }), true);
  assert.equal(portalSessionReady({ aal: "unknown", mfa_required: false, password_session: true }), false);
});
test("administration validates scope, explicit activation and unknown fields", () => {
  assert.equal(
    administrationCommand.safeParse({ action: "snapshot", query: "" }).success,
    false,
  );
  assert.equal(
    administrationCommand.safeParse({
      action: "invite",
      organizationId,
      name: "Test",
      email: "test@example.invalid",
      role: "owner",
      identityAttested: true,
    }).success,
    false,
  );
  assert.equal(
    administrationCommand.safeParse({
      action: "patient",
      organizationId,
      name: "Test",
      email: "test@example.invalid",
      identity: "TEST-123",
      identityAttested: false,
    }).success,
    false,
  );
  assert.equal(
    administrationCommand.safeParse({
      action: "snapshot",
      organizationId,
      query: "",
      serviceRole: "admin",
    }).success,
    false,
  );
});
test("invitation state distinguishes expired, cancelled and accepted records", () => {
  const i: Invitation = {
    id: "test",
    display_name: "Test",
    email: "test@example.invalid",
    role: "doctor",
    revision: 1,
    expires_at: "2026-11-20T00:00:00Z",
    cancelled_at: null,
    accepted_at: null,
  };
  const now = Date.parse("2026-11-17T00:00:00Z");
  assert.equal(invitationState(i, now), "Väntar på aktivering");
  assert.equal(
    invitationState(i, Date.parse("2026-11-21T00:00:00Z")),
    "Utgången",
  );
  assert.equal(
    invitationState({ ...i, cancelled_at: "2026-11-17T00:00:00Z" }, now),
    "Återkallad",
  );
  assert.equal(
    invitationState({ ...i, accepted_at: "2026-11-17T00:00:00Z" }, now),
    "Aktiverad",
  );
});

test("care team edits require clinic scope, explicit doctor selection and a revision", () => {
  const command = { action: "careTeam", organizationId,
    nurseId: "10000000-0000-4000-8000-000000000003", doctorId: null, revision: 0 };
  assert.equal(administrationCommand.safeParse(command).success, true);
  assert.equal(administrationCommand.safeParse({ ...command, doctorId: undefined }).success, false);
  assert.equal(administrationCommand.safeParse({ ...command, revision: -1 }).success, false);
  assert.equal(administrationCommand.safeParse({ ...command, grantPatientAccess: true }).success, false);
});

test("patient totals come from the database when it sends them, not from the bounded list", () => {
  const patient = (id: string, active = true, identity_verified = true) =>
    ({ id, display_name: id, identity_label: id, identity_verified, active, revision: 1 });
  const data: AdministrationData = {
    members: [], invitations: [], audit: [],
    patients: [patient("a"), patient("b", true, false), patient("c", false)],
    assignments: [{ patient_id: "a", clinician_id: "x", active: true, revision: 1 }, { patient_id: "b", clinician_id: "x", active: false, revision: 2 }],
  };
  assert.deepEqual(patientTotals(data), { patients: 2, unassigned: 1, unverified: 1 });
  assert.deepEqual(patientTotals({ ...data, totals: { patients: 130, unassigned: 10, unverified: 4 } }), { patients: 130, unassigned: 10, unverified: 4 });
});
