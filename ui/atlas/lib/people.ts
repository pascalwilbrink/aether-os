/**
 * The people list: each person with their departments, teams and access
 * (their organization role, once they've signed up), and searching and
 * filtering it in the browser. Tested (`people.test.ts`).
 */
import type { InvitationSummary, OrganizationRole } from "./api/polis";
import { highestRole, type Member } from "./members";

export type AccessState =
  | { kind: "member"; role: OrganizationRole; disabled: boolean }
  | { kind: "no_access" }
  /** A pending invitation (`docs/invitations.md`): signed up or not, no access yet. */
  | { kind: "invited"; role: InvitationSummary["role"]; signedUp: boolean }
  | { kind: "not_signed_up" };

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  /** Their job title, if given. */
  title: string | null;
  departments: { id: string; name: string }[];
  teams: { id: string; name: string }[];
  access: AccessState;
  /** Their current or last invitation, if any. */
  invitation: InvitationSummary | null;
}

export type AccessFilter =
  | "all"
  | "member"
  | "no_access"
  | "invited"
  | "not_signed_up";

export function personRows(
  persons: {
    id: string;
    name: string;
    email: string;
    role: string | null;
    departmentIds: string[];
    userId: string | null;
    invitation?: InvitationSummary | null;
  }[],
  departments: { id: string; name: string }[],
  /** Active teams with their members' person IDs. */
  teams: { id: string; name: string; personIds: string[] }[],
  members: Member[],
): PersonRow[] {
  const departmentName = new Map(departments.map((d) => [d.id, d.name]));
  const memberByUser = new Map(members.map((m) => [m.userId, m]));
  return persons
    .map((person) => {
      const member = person.userId
        ? memberByUser.get(person.userId)
        : undefined;
      const invitation = person.invitation ?? null;
      const access: AccessState = member
        ? {
            kind: "member",
            role: highestRole(member.roles),
            disabled: member.disabled,
          }
        : invitation?.status === "pending"
          ? {
              kind: "invited",
              role: invitation.role,
              signedUp: person.userId !== null,
            }
          : person.userId === null
            ? { kind: "not_signed_up" }
            : { kind: "no_access" };
      return {
        id: person.id,
        name: person.name,
        email: person.email,
        title: person.role,
        departments: person.departmentIds.flatMap((id) => {
          const name = departmentName.get(id);
          return name ? [{ id, name }] : [];
        }),
        teams: teams
          .filter((team) => team.personIds.includes(person.id))
          .map((team) => ({ id: team.id, name: team.name })),
        access,
        invitation,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** People matching a search (name, email, title, departments, teams), a department ("all", "none" or an ID) and an access state. */
export function filterPeople(
  rows: PersonRow[],
  query: string,
  department: string,
  access: AccessFilter,
): PersonRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (access === "all" || row.access.kind === access) &&
      (department === "all" ||
        (department === "none"
          ? row.departments.length === 0
          : row.departments.some((d) => d.id === department))) &&
      (needle === "" ||
        [
          row.name,
          row.email,
          row.title ?? "",
          ...row.departments.map((d) => d.name),
          ...row.teams.map((t) => t.name),
        ].some((text) => text.toLowerCase().includes(needle))),
  );
}

export function peopleTotals(rows: PersonRow[]) {
  return {
    people: rows.length,
    signedUp: rows.filter(
      (row) =>
        row.access.kind === "member" ||
        row.access.kind === "no_access" ||
        (row.access.kind === "invited" && row.access.signedUp),
    ).length,
    withAccess: rows.filter((row) => row.access.kind === "member").length,
    awaitingAccess: rows.filter((row) => row.access.kind === "no_access")
      .length,
    invited: rows.filter((row) => row.access.kind === "invited").length,
    withoutDepartment: rows.filter((row) => row.departments.length === 0)
      .length,
  };
}
