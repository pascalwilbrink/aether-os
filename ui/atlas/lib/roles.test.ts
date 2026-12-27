import { describe, expect, it } from "vitest";

import {
  areaOf,
  permissionCounts,
  permissionGroups,
  roleHolders,
} from "./roles";

const permission = (
  name: string,
  scope: "organization" | "project",
  roles: string[],
) => ({
  name,
  scope,
  description: "",
  roles,
  peopleOnly: false,
  inSessions: false,
});

const permissions = [
  permission("org:read", "organization", [
    "owner",
    "admin",
    "member",
    "viewer",
  ]),
  permission("org:audit:read", "organization", ["owner", "admin"]),
  permission("agent:read", "organization", [
    "owner",
    "admin",
    "member",
    "viewer",
  ]),
  permission("org:knowledge:read", "organization", [
    "owner",
    "admin",
    "member",
    "viewer",
  ]),
  permission("zebra:feed", "organization", ["owner"]),
  permission("task:approve", "project", ["admin", "approver"]),
  permission("task:read", "project", ["admin", "approver", "editor", "viewer"]),
];

describe("areaOf", () => {
  it("takes the area from the permission's name", () => {
    expect(areaOf("org:read")).toBe("organization");
    expect(areaOf("org:knowledge:publish")).toBe("knowledge");
    expect(areaOf("service-account:manage")).toBe("service-account");
    expect(areaOf("task:approve")).toBe("task");
  });
});

describe("permissionGroups", () => {
  it("groups one scope by area, known areas in order and unknown ones last", () => {
    const groups = permissionGroups(permissions, "organization");
    expect(groups.map((g) => g.label)).toEqual([
      "The organization",
      "Agents",
      "Knowledge",
      "Audit log",
      "zebra",
    ]);
    expect(permissionGroups(permissions, "project")).toEqual([
      expect.objectContaining({
        label: "Tasks",
        permissions: [permissions[5], permissions[6]],
      }),
    ]);
  });
});

describe("permissionCounts", () => {
  it("counts what each role holds in a scope", () => {
    expect(
      permissionCounts(permissions, "organization", ["owner", "viewer"]),
    ).toEqual({
      owner: 5,
      viewer: 3,
    });
    expect(
      permissionCounts(permissions, "project", ["approver", "viewer"]),
    ).toEqual({
      approver: 2,
      viewer: 1,
    });
  });
});

describe("roleHolders", () => {
  it("counts each member once, by their highest role", () => {
    expect(
      roleHolders(
        [
          { subjectType: "user", roles: ["viewer", "owner"] },
          { subjectType: "user", roles: ["member"] },
          { subjectType: "service_account", roles: ["member"] },
          { subjectType: "user", roles: [] },
        ],
        ["owner", "admin", "member", "viewer"],
      ),
    ).toEqual({
      owner: { people: 1, accounts: 0 },
      admin: { people: 0, accounts: 0 },
      member: { people: 1, accounts: 1 },
      viewer: { people: 0, accounts: 0 },
    });
  });
});
