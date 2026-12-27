import { describe, expect, it } from "vitest";

import type { AuditEntry } from "./api/mnemon";
import {
  actorLabel,
  auditFiltersFrom,
  auditHref,
  auditQuery,
  auditRows,
  eventLabel,
  type Names,
} from "./audit";

const PROJECT = "0b0f6a52-4a5d-4c0e-9d7e-1f2a3b4c5d6e";
const names: Names = new Map([
  ["user-1", { name: "Ada Lovelace", kind: "person" }],
  ["account-1", { name: "Nightly triage", kind: "service account" }],
]);

const entry = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  id: "e1",
  organizationId: "o",
  projectId: PROJECT,
  service: "hephaestus",
  eventType: "task.succeeded",
  schemaVersion: 1,
  aggregateId: "t1",
  aggregateVersion: 3,
  actor: { sub: "user-1", type: "user", actedFor: null },
  occurredAt: "2026-12-20T10:00:00.000Z",
  recordedAt: "2026-12-20T10:00:01.000Z",
  payload: { taskId: "t1" },
  payloadTruncated: false,
  ...overrides,
});

describe("auditFiltersFrom", () => {
  it("keeps valid filters and drops malformed ones", () => {
    expect(
      auditFiltersFrom({
        service: "kairos",
        eventType: " task. ",
        actor: "user-1",
        projectId: PROJECT,
        from: "2026-12-01",
        to: "2026-13-45",
        cursor: "abc",
      }),
    ).toEqual({
      filters: {
        service: "kairos",
        eventType: "task.",
        actor: "user-1",
        projectId: PROJECT,
        from: "2026-12-01",
      },
      cursor: "abc",
    });
    expect(auditFiltersFrom({ service: "zeus", projectId: "nope" })).toEqual({
      filters: {},
      cursor: null,
    });
  });
});

describe("auditQuery", () => {
  it("asks for whole days, the last one included", () => {
    expect(auditQuery({ from: "2026-12-01", to: "2026-12-31" })).toMatchObject({
      from: "2026-12-01T00:00:00.000Z",
      to: "2027-01-01T00:00:00.000Z",
    });
  });
});

describe("auditHref", () => {
  it("keeps the filters and the cursor in the URL", () => {
    expect(auditHref("/a", {})).toBe("/a");
    expect(auditHref("/a", { service: "polis" }, "c")).toBe(
      "/a?service=polis&cursor=c",
    );
  });
});

describe("eventLabel", () => {
  it("reads an event type as words", () => {
    expect(eventLabel("task.succeeded")).toBe("Task succeeded");
    expect(eventLabel("work-item.transitioned")).toBe("Work item transitioned");
    expect(eventLabel("git.pull-request.updated")).toBe(
      "Git pull request updated",
    );
    expect(eventLabel("api-key.revoked")).toBe("API key revoked");
  });
});

describe("actorLabel", () => {
  it("names people and accounts, and whom they acted for", () => {
    expect(
      actorLabel({ sub: "user-1", type: "user", actedFor: null }, names),
    ).toEqual({
      who: "Ada Lovelace",
      kind: "person",
      onBehalfOf: null,
    });
    expect(
      actorLabel(
        { sub: "account-1", type: "service_account", actedFor: "kairos" },
        names,
      ),
    ).toEqual({
      who: "Nightly triage",
      kind: "service account",
      onBehalfOf: "Kairos",
    });
  });

  it("names platform services, unknown subs and the system", () => {
    expect(
      actorLabel({ sub: "kairos", type: "service", actedFor: null }, names).who,
    ).toBe("Kairos");
    expect(
      actorLabel(
        {
          sub: "9f1c2d3e-0000-0000-0000-000000000000",
          type: "user",
          actedFor: null,
        },
        names,
      ).who,
    ).toBe("9f1c2d3e…");
    expect(actorLabel(null, names)).toEqual({
      who: "Aether-os",
      kind: "system",
      onBehalfOf: null,
    });
  });
});

describe("auditRows", () => {
  it("names the project, the service and what happened", () => {
    const [row] = auditRows([entry()], names, new Map([[PROJECT, "Website"]]));
    expect(row).toMatchObject({
      who: "Ada Lovelace",
      what: "Task succeeded",
      service: "Hephaestus",
      project: "Website",
      payload: JSON.stringify({ taskId: "t1" }, null, 2),
    });
    expect(
      auditRows([entry({ projectId: null })], names, new Map())[0].project,
    ).toBeNull();
  });

  it("words Pistis's sign-ins, naming the account a failed one tried", () => {
    const [signedIn, failed] = auditRows(
      [
        entry({
          service: "pistis",
          eventType: "sign-in.succeeded",
          projectId: null,
          payload: {
            userId: "user-1",
            clientId: "atlas",
            method: "external",
            provider: "entra",
          },
        }),
        entry({
          service: "pistis",
          eventType: "sign-in.failed",
          projectId: null,
          actor: null,
          payload: {
            userId: "user-1",
            clientId: "iris",
            method: "password",
            provider: null,
            reason: "invalid_credentials",
          },
        }),
      ],
      names,
      new Map(),
    );
    expect(signedIn).toMatchObject({
      who: "Ada Lovelace",
      what: "Signed in to Atlas through entra",
    });
    expect(failed).toMatchObject({
      who: "Someone",
      kind: "unknown",
      what: "Sign-in failed as Ada Lovelace to Iris: a wrong password",
    });
  });
});
