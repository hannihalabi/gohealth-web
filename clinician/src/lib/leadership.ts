import { z } from "zod";

export const leadershipRoles = ["investor", "ceo", "coo", "cmo", "cfo", "cto"] as const;
export type LeadershipRole = (typeof leadershipRoles)[number];

/** Short abbreviation and the Swedish title shown under it. */
export const leadershipTitles: Record<LeadershipRole, { short: string; long: string }> = {
  investor: { short: "VC", long: "Riskkapitalinvesterare" },
  ceo: { short: "CEO", long: "Verkställande direktör" },
  coo: { short: "COO", long: "Driftschef" },
  cmo: { short: "CMO", long: "Marknadschef" },
  cfo: { short: "CFO", long: "Finanschef" },
  cto: { short: "CTO", long: "Teknikchef" },
};

export type LeadershipEntry = { role: LeadershipRole; name: string; revision: number };

export const leadershipRequest = z.object({ action: z.literal("leadership"), organizationId: z.uuid() }).strict();
export const setLeadershipRequest = z.object({
  action: z.literal("setLeadership"),
  organizationId: z.uuid(),
  role: z.enum(leadershipRoles),
  name: z.string().trim().max(160),
  revision: z.number().int().min(0),
}).strict();

/** Fills in a vacant entry (revision 0, blank name) for every title not yet set. */
export function withVacancies(entries: LeadershipEntry[]): Record<LeadershipRole, LeadershipEntry> {
  const byRole = Object.fromEntries(entries.map((entry) => [entry.role, entry]));
  return Object.fromEntries(
    leadershipRoles.map((role) => [role, byRole[role] ?? { role, name: "", revision: 0 }]),
  ) as Record<LeadershipRole, LeadershipEntry>;
}
