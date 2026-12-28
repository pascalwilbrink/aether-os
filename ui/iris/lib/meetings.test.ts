import { describe, expect, it } from "vitest";

import {
  activeParticipants,
  agendaOf,
  agendaText,
  allowedRetentions,
  channelLabel,
  conversationPath,
  instantOf,
  localOf,
  meetingActions,
  meetingFieldsOf,
  meetingPath,
  meetingSettingsOf,
  meetingsPath,
  meetingUpdateOf,
  newMeetingOf,
  participantOf,
  scheduleLabel,
  type Meeting,
} from "./meetings";

const ORG = "0193a1b2-c3d4-7e5f-8a9b-000000000001";
const PROJECT = "0193a1b2-c3d4-7e5f-8a9b-000000000003";
const ID = "0193a1b2-c3d4-7e5f-8a9b-000000000009";

describe("meetings", () => {
  it("has a page per scope", () => {
    expect(meetingsPath({ organizationId: ORG, projectId: PROJECT })).toBe(
      `/orgs/${ORG}/projects/${PROJECT}/meetings`,
    );
    expect(meetingsPath({ organizationId: ORG, projectId: null })).toBe(
      `/orgs/${ORG}/meetings`,
    );
    expect(meetingPath({ organizationId: ORG, projectId: null, id: ID })).toBe(
      `/orgs/${ORG}/meetings/${ID}`,
    );
  });

  it("offers what each status allows", () => {
    expect(meetingActions("scheduled")).toEqual(["start", "cancel"]);
    expect(meetingActions("live")).toEqual(["end"]);
    expect(meetingActions("ended")).toEqual([]);
    expect(meetingActions("cancelled")).toEqual([]);
  });

  it("offers what may be kept up to the organization's limit", () => {
    expect(allowedRetentions("transcript").map((r) => r.value)).toEqual([
      "transcript",
    ]);
    expect(allowedRetentions("video").map((r) => r.value)).toEqual([
      "transcript",
      "audio",
      "video",
    ]);
  });

  it("reads a local time in the meeting's time zone, across daylight saving", () => {
    expect(instantOf("2026-12-29T10:00", "Europe/Amsterdam")).toBe(
      "2026-12-29T09:00:00.000Z",
    );
    expect(instantOf("2026-07-01T10:00", "Europe/Amsterdam")).toBe(
      "2026-07-01T08:00:00.000Z",
    );
    expect(instantOf("2026-07-01T10:00", "America/New_York")).toBe(
      "2026-07-01T14:00:00.000Z",
    );
    expect(instantOf("tomorrow", "UTC")).toBeNull();
    expect(localOf("2026-07-01T08:00:00.000Z", "Europe/Amsterdam")).toBe(
      "2026-07-01T10:00",
    );
  });

  it("reads the agenda's lines with their minutes, keys unique", () => {
    const parsed = agendaOf("Welcome (5)\n\nRoadmap (30 min)\nRoadmap\n");
    expect(parsed).toEqual({
      agenda: [
        { key: "welcome", title: "Welcome", notes: null, minutes: 5 },
        { key: "roadmap", title: "Roadmap", notes: null, minutes: 30 },
        { key: "roadmap-2", title: "Roadmap", notes: null, minutes: null },
      ],
    });
    if ("agenda" in parsed) {
      expect(agendaText(parsed.agenda)).toBe(
        "Welcome (5)\nRoadmap (30)\nRoadmap",
      );
    }
    expect(agendaOf("Long (999)")).toHaveProperty("error");
  });

  it("makes a new meeting from its form", () => {
    expect(
      newMeetingOf(
        {
          title: " Sprint review ",
          purpose: "See what's done",
          start: "2026-12-29T10:00",
          minutes: "45",
          timeZone: "Europe/Amsterdam",
          agenda: "Demo (30)",
          retention: "audio",
          callUrl: "https://meet.google.com/abc-defg-hij",
          for: "team:t1",
        },
        null,
      ),
    ).toEqual({
      request: {
        title: "Sprint review",
        purpose: "See what's done",
        description: null,
        scheduledStart: "2026-12-29T09:00:00.000Z",
        scheduledEnd: "2026-12-29T09:45:00.000Z",
        timeZone: "Europe/Amsterdam",
        agenda: [{ key: "demo", title: "Demo", notes: null, minutes: 30 }],
        retention: "audio",
        context: [],
        projectId: null,
        departmentId: null,
        teamId: "t1",
        channels: [
          {
            medium: "external_call",
            url: "https://meet.google.com/abc-defg-hij",
          },
        ],
      },
    });
    // A project's meeting has no department or team.
    const inProject = newMeetingOf({ title: "x", for: "team:t1" }, PROJECT);
    expect("request" in inProject && inProject.request.teamId).toBe(null);
    expect(newMeetingOf({ title: "" }, null)).toHaveProperty("error");
    expect(newMeetingOf({ title: "x", minutes: "30" }, null)).toHaveProperty(
      "error",
    );
    expect(
      newMeetingOf({ title: "x", callUrl: "http://zoom.us/j/1" }, null),
    ).toHaveProperty("error");
    expect(newMeetingOf({ title: "x", timeZone: "Mars/Base" }, null)).toEqual({
      error: "Choose a time zone.",
    });
  });

  const meeting: Meeting = {
    id: ID,
    organizationId: ORG,
    projectId: PROJECT,
    departmentId: null,
    teamId: null,
    title: "Review",
    description: null,
    purpose: "Decide",
    status: "scheduled",
    scheduledStart: "2026-12-29T09:00:00.000Z",
    scheduledEnd: "2026-12-29T10:30:00.000Z",
    timeZone: "Europe/Amsterdam",
    startedAt: null,
    endedAt: null,
    organizerId: "u1",
    agenda: [{ key: "a", title: "A", notes: null, minutes: 10 }],
    context: [{ kind: "work_item", id: ID, title: null }],
    retention: "transcript",
    participants: [
      {
        id: "p2",
        kind: "agent",
        personId: null,
        subject: null,
        displayName: "Ada",
        email: null,
        agentId: "a1",
        councilId: null,
        role: "notetaker",
        status: "invited",
        firstJoinedAt: null,
        lastLeftAt: null,
      },
      {
        id: "p1",
        kind: "person",
        personId: "x",
        subject: "u1",
        displayName: "Zoe",
        email: "zoe@example.com",
        agentId: null,
        councilId: null,
        role: "organizer",
        status: "accepted",
        firstJoinedAt: null,
        lastLeftAt: null,
      },
      {
        id: "p3",
        kind: "guest",
        personId: null,
        subject: null,
        displayName: "Gone",
        email: null,
        agentId: null,
        councilId: null,
        role: "attendee",
        status: "removed",
        firstJoinedAt: null,
        lastLeftAt: null,
      },
    ],
    channels: [],
    bots: [],
    createdBy: "u1",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    version: 3,
  };

  it("fills the edit form and reads it back, keeping the context", () => {
    const fields = meetingFieldsOf(meeting);
    expect(fields).toMatchObject({
      start: "2026-12-29T10:00",
      minutes: "90",
      timeZone: "Europe/Amsterdam",
      agenda: "A (10)",
    });
    const update = meetingUpdateOf(fields, meeting);
    expect("request" in update && update.request).toMatchObject({
      scheduledStart: meeting.scheduledStart,
      scheduledEnd: meeting.scheduledEnd,
      context: meeting.context,
    });
  });

  it("lists who takes part, the organizer first, removed ones left out", () => {
    expect(activeParticipants(meeting).map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("says when and where", () => {
    expect(scheduleLabel(meeting)).toBe(
      "Tue, 29 Dec 2026, 10:00–11:30 (Europe/Amsterdam)",
    );
    expect(scheduleLabel({ ...meeting, scheduledStart: null })).toBe(
      "Not scheduled",
    );
    expect(
      channelLabel({ medium: "external_call", platform: "google_meet" }),
    ).toBe("Google Meet call");
    expect(channelLabel({ medium: "external_call", platform: "other" })).toBe(
      "Call",
    );
    expect(channelLabel({ medium: "aether_text", platform: null })).toBe(
      "Conversation with agents",
    );
  });

  it("links a conversation to its session in the project", () => {
    const scope = { organizationId: "o", projectId: "p" };
    expect(
      conversationPath(scope, { medium: "aether_text", sessionId: "s" }),
    ).toBe("/orgs/o/projects/p/sessions/s");
    expect(
      conversationPath(scope, { medium: "aether_text", sessionId: null }),
    ).toBeNull();
    expect(
      conversationPath(
        { organizationId: "o", projectId: null },
        { medium: "aether_text", sessionId: "s" },
      ),
    ).toBeNull();
  });

  it("reads a participant from the form", () => {
    const names = new Map([["agent:a1", "Ada"]]);
    expect(participantOf({ who: "person:x", role: "observer" }, names)).toEqual(
      { request: { kind: "person", personId: "x", role: "observer" } },
    );
    expect(participantOf({ who: "agent:a1" }, names)).toEqual({
      request: {
        kind: "agent",
        agentId: "a1",
        displayName: "Ada",
        role: "attendee",
      },
    });
    expect(
      participantOf(
        { who: "guest", guestName: "Bo", guestEmail: "bo@example.com" },
        names,
      ),
    ).toEqual({
      request: {
        kind: "guest",
        displayName: "Bo",
        email: "bo@example.com",
        role: "attendee",
      },
    });
    expect(participantOf({ who: "guest" }, names)).toHaveProperty("error");
    expect(
      participantOf({ who: "agent:a1", role: "organizer" }, names),
    ).toEqual({ error: "Choose a role." });
  });

  it("reads the organization's settings", () => {
    expect(
      meetingSettingsOf({
        maxRetention: "video",
        externalParticipants: "on",
        botName: " Notes ",
      }),
    ).toEqual({
      request: {
        maxRetention: "video",
        externalParticipants: true,
        botName: "Notes",
      },
    });
    expect(
      meetingSettingsOf({ maxRetention: "all", botName: "x" }),
    ).toHaveProperty("error");
  });
});
