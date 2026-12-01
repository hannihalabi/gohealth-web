import { roleNames, roleShortNames, type StaffRole } from "@/lib/administration";
import "./role-badge.css";

/** Role as a Swedish healthcare name badge: Läkare red, Sjuksköterska blue, Psykolog orange, Medicinsk sekreterare purple. */
export function RoleBadge({ role, small = false, short = false }: { role: string; small?: boolean; short?: boolean }) {
  if (role === "patient")
    return <span className={`role-badge role-patient${small ? " is-small" : ""}`}>Patient</span>;
  const known = role in roleNames;
  const names = short ? roleShortNames : roleNames;
  return (
    <span className={`role-badge role-${known ? role : "other"}${small ? " is-small" : ""}`}>
      {known ? names[role as StaffRole] : "Vårdpersonal"}
    </span>
  );
}
