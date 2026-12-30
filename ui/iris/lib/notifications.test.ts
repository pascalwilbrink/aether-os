import { describe, expect, it } from "vitest";

import {
  inboxFilter,
  NOTIFICATION_TYPE_LABELS,
  notificationHref,
  preferencesFromForm,
  unreadBadge,
} from "./notifications";

const ORG = "0193a1b2-c3d4-7e5f-8a9b-000000000001";
const OTHER = "0193a1b2-c3d4-7e5f-8a9b-000000000002";
const PROJECT = "0193a1b2-c3d4-7e5f-8a9b-000000000003";

describe("notification helpers", () => {
  it("opens only this organization's pages in Iris", () => {
    const task = `/orgs/${ORG}/projects/${PROJECT}/tasks/${PROJECT}`;
    expect(notificationHref({ link: task }, ORG)).toBe(task);
    expect(notificationHref({ link: `${task}#budget` }, ORG)).toBe(
      `${task}#budget`,
    );
    expect(notificationHref({ link: `/orgs/${ORG}` }, ORG)).toBe(
      `/orgs/${ORG}`,
    );
    expect(notificationHref({ link: `/orgs/${ORG}/budget` }, ORG)).toBe(
      `/orgs/${ORG}/budget`,
    );

    for (const link of [
      "https://evil.example/orgs",
      "//evil.example",
      `/orgs/${OTHER}/budget`,
      `/orgs/${ORG}/../../auth/sign-out`,
      `/orgs/${ORG}/budget?next=https://evil.example`,
      "javascript:alert(1)",
    ]) {
      expect(notificationHref({ link }, ORG)).toBe(`/orgs/${ORG}`);
    }
  });

  it("counts unread for the inbox link", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(7)).toBe("7");
    expect(unreadBadge(120)).toBe("99+");
  });

  it("shows unread ones unless asked for all", () => {
    expect(inboxFilter(undefined)).toBe("unread");
    expect(inboxFilter("all")).toBe("all");
    expect(inboxFilter(["all"])).toBe("unread");
  });
});

describe("knowledge notifications", () => {
  it("label Episteme's and open the resource's page", () => {
    expect(NOTIFICATION_TYPE_LABELS.knowledge_review_due).toBe("Knowledge");
    const resource = `/orgs/${ORG}/knowledge/0193a1b2-c3d4-7e5f-8a9b-000000000010`;
    expect(notificationHref({ link: resource }, ORG)).toBe(resource);
  });
});

describe("the preferences form", () => {
  it("becomes Kerykes's request, unknown values falling back", () => {
    const form = new FormData();
    form.set("email:review_requested", "digest");
    form.set("email:task_failed", "off");
    form.set("email:task_paused", "everything");
    form.set("push:task_failed", "off");
    form.set("push:task_paused", "immediate");
    form.set("push:review_requested", "digest");
    form.set("digestHour", "7");
    form.set("timeZone", " Europe/Amsterdam ");
    expect(
      preferencesFromForm(form, [
        "review_requested",
        "task_failed",
        "task_paused",
        "budget_threshold",
      ]),
    ).toEqual({
      email: [
        { type: "review_requested", delivery: "digest" },
        { type: "task_failed", delivery: "off" },
        { type: "task_paused", delivery: "default" },
        { type: "budget_threshold", delivery: "default" },
      ],
      push: [
        { type: "review_requested", delivery: "default" },
        { type: "task_failed", delivery: "off" },
        { type: "task_paused", delivery: "immediate" },
        { type: "budget_threshold", delivery: "default" },
      ],
      digestHour: 7,
      timeZone: "Europe/Amsterdam",
    });
    const empty = preferencesFromForm(new FormData(), []);
    expect(empty).toEqual({
      email: [],
      push: [],
      digestHour: 8,
      timeZone: "UTC",
    });
    const late = new FormData();
    late.set("digestHour", "24");
    expect(preferencesFromForm(late, []).digestHour).toBe(8);
  });
});
