import { describe, expect, it } from "vitest";

import type { ServiceAccount } from "./api/pistis";
import type { ProjectMembership } from "./api/polis";
import { runnableServiceAccounts } from "./members";

const ORG = "org-1";
const grant = (
  subjectType: "user" | "service_account",
  subject: string,
  role: ProjectMembership["role"],
) =>
  ({
    id: `g-${subject}`,
    organizationId: ORG,
    projectId: "p-1",
    subjectType,
    subject,
    role,
    version: 1,
    createdBy: "u-ada",
    createdAt: "2026-11-18T10:00:00.000Z",
    updatedAt: "2026-11-18T10:00:00.000Z",
  }) satisfies ProjectMembership;
const account = (
  id: string,
  name: string,
  status: ServiceAccount["status"] = "active",
): ServiceAccount => ({
  id,
  organizationId: ORG,
  name,
  description: "",
  status,
  createdBy: "u-ada",
  createdAt: "2026-11-18T10:00:00.000Z",
  updatedAt: "2026-11-18T10:00:00.000Z",
});

describe("service accounts", () => {
  const accounts = [
    account("sa-bot", "ci-bot"),
    account("sa-new", "new-bot"),
    account("sa-off", "old-bot", "disabled"),
  ];

  it("runs tasks only when active and with a role in the project", () => {
    expect(
      runnableServiceAccounts(accounts, [
        grant("service_account", "sa-bot", "editor"),
        grant("service_account", "sa-off", "editor"),
        grant("user", "sa-new", "editor"),
      ]).map((a) => a.name),
    ).toEqual(["ci-bot"]);
  });
});
