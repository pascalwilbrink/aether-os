import { describe, expect, it } from "vitest";

import type { Member } from "./members";
import { filterPeople, peopleTotals, personRows } from "./people";

const person = (
  id: string,
  name: string,
  userId: string | null,
  departmentIds: string[] = [],
  role: string | null = null,
) => ({ id, name, email: `${id}@example.com`, role, departmentIds, userId });

const member = (userId: string, roles: Member["roles"], disabled = false): Member => ({
  membershipId: `m-${userId}`,
  userId,
  name: userId,
  email: null,
  roles,
  personId: null,
  disabled,
});

const rows = personRows(
  [
    person("p3", "Cy", null),
    person("p1", "Ada", "u1", ["d1"], "Staff engineer"),
    person("p2", "Bo", "u2", ["d1", "d2"]),
  ],
  [
    { id: "d1", name: "Engineering" },
    { id: "d2", name: "Finance" },
  ],
  [{ id: "t1", name: "Platform", personIds: ["p1"] }],
  [member("u1", ["member", "admin"])],
);

describe("personRows", () => {
  it("joins departments, teams and access, by name", () => {
    expect(rows.map((r) => [r.name, r.access])).toEqual([
      ["Ada", { kind: "member", role: "admin", disabled: false }],
      ["Bo", { kind: "no_access" }],
      ["Cy", { kind: "not_signed_up" }],
    ]);
    expect(rows[0].teams).toEqual([{ id: "t1", name: "Platform" }]);
    expect(rows[1].departments.map((d) => d.name)).toEqual(["Engineering", "Finance"]);
  });
});

describe("filterPeople", () => {
  const ids = (q: string, d: string, a: Parameters<typeof filterPeople>[3]) =>
    filterPeople(rows, q, d, a).map((r) => r.id);
  it("searches names, emails, titles, departments and teams", () => {
    expect(ids("staff", "all", "all")).toEqual(["p1"]);
    expect(ids("platform", "all", "all")).toEqual(["p1"]);
    expect(ids("p2@", "all", "all")).toEqual(["p2"]);
    expect(ids("finance", "all", "all")).toEqual(["p2"]);
  });
  it("filters by department and access", () => {
    expect(ids("", "d2", "all")).toEqual(["p2"]);
    expect(ids("", "none", "all")).toEqual(["p3"]);
    expect(ids("", "all", "no_access")).toEqual(["p2"]);
  });
});

describe("peopleTotals", () => {
  it("counts sign-ups and access", () => {
    expect(peopleTotals(rows)).toEqual({
      people: 3,
      signedUp: 2,
      withAccess: 1,
      awaitingAccess: 1,
      withoutDepartment: 1,
    });
  });
});
