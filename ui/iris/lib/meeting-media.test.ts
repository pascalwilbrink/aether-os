import { describe, expect, it } from "vitest";

import {
  afterOf,
  botFailureText,
  botRequestOf,
  callsForBots,
  capabilitiesAllowed,
  withLiveSegments,
  capabilitiesLabel,
  isBotActive,
  mappingNote,
  offsetLabel,
  recallConnectionOf,
  speakerNames,
  transcriptDownloadHref,
  transcriptPath,
} from "./meeting-media";

const ORG = "00000000-0000-4000-8000-000000000001";
const MEETING = "00000000-0000-4000-8000-000000000002";
const PROJECT = "00000000-0000-4000-8000-000000000003";
const CALL = "00000000-0000-4000-8000-000000000004";
const OTHER_CALL = "00000000-0000-4000-8000-000000000005";
const ANA = "00000000-0000-4000-8000-000000000006";
const BEN = "00000000-0000-4000-8000-000000000007";

describe("bots", () => {
  it("knows which bots are still active", () => {
    expect(isBotActive("requested")).toBe(true);
    expect(isBotActive("waiting_room")).toBe(true);
    expect(isBotActive("in_call")).toBe(true);
    expect(isBotActive("left")).toBe(false);
    expect(isBotActive("failed")).toBe(false);
    expect(isBotActive("cancelled")).toBe(false);
  });

  it("says why a bot failed", () => {
    expect(botFailureText(null)).toBeNull();
    expect(botFailureText({ reason: "not_admitted", detail: null })).toBe(
      "Nobody let it in from the waiting room.",
    );
  });

  it("allows what the meeting may keep", () => {
    expect(capabilitiesAllowed("transcript")).toEqual([
      "transcribe",
      "live_transcript",
    ]);
    expect(capabilitiesAllowed("audio")).toEqual([
      "transcribe",
      "record_audio",
      "live_transcript",
    ]);
    expect(capabilitiesAllowed("video")).toHaveLength(4);
    expect(capabilitiesLabel(["record_audio", "transcribe"])).toBe(
      "Transcribe, Record audio",
    );
  });

  it("adds a live transcript's new segments once each, in order", () => {
    const seg = (ordinal: number, text = `s${ordinal}`) => ({
      ordinal,
      speakerKey: "1",
      startMs: ordinal * 1000,
      endMs: ordinal * 1000 + 500,
      text,
    });
    const now = withLiveSegments([seg(0), seg(1)], [seg(1, "again"), seg(2)]);
    expect(now.map((s) => s.text)).toEqual(["s0", "again", "s2"]);
    expect(withLiveSegments(now, [seg(3)], 2).map((s) => s.ordinal)).toEqual([
      2, 3,
    ]);
  });

  it("offers calls without an active bot", () => {
    const channels = [
      {
        id: CALL,
        medium: "external_call" as const,
        status: "pending" as const,
      },
      {
        id: OTHER_CALL,
        medium: "external_call" as const,
        status: "live" as const,
      },
      { id: ANA, medium: "external_call" as const, status: "ended" as const },
      { id: BEN, medium: "aether_room" as const, status: "live" as const },
    ];
    expect(
      callsForBots(channels, [
        { channelId: OTHER_CALL, status: "in_call" },
      ]).map((channel) => channel.id),
    ).toEqual([CALL]);
    expect(
      callsForBots(channels, [{ channelId: OTHER_CALL, status: "failed" }]).map(
        (channel) => channel.id,
      ),
    ).toEqual([CALL, OTHER_CALL]);
  });

  it("builds a bot request within the meeting's retention", () => {
    expect(botRequestOf({ channelId: CALL }, [], "audio")).toEqual({
      request: { channelId: CALL },
    });
    expect(
      botRequestOf(
        { channelId: CALL },
        ["transcribe", "record_audio"],
        "audio",
      ),
    ).toEqual({
      request: {
        channelId: CALL,
        capabilities: ["transcribe", "record_audio"],
      },
    });
    expect(
      botRequestOf({ channelId: CALL }, ["record_video"], "audio"),
    ).toEqual({
      error: "The meeting may not keep that much.",
    });
    expect(
      botRequestOf({ channelId: CALL }, ["record_audio"], "audio"),
    ).toEqual({
      error: "A notes bot always transcribes.",
    });
    expect(botRequestOf({}, [], "audio")).toHaveProperty("error");
  });
});

describe("transcripts", () => {
  it("writes offsets as clock times", () => {
    expect(offsetLabel(0)).toBe("0:00");
    expect(offsetLabel(65_400)).toBe("1:05");
    expect(offsetLabel(3_723_000)).toBe("1:02:03");
  });

  it("names speakers by their participant, else by what was heard", () => {
    const names = speakerNames(
      [
        { speakerKey: "1", label: "Ana (Zoom)", participantId: ANA },
        { speakerKey: "2", label: "Guest", participantId: null },
        { speakerKey: "3", label: "", participantId: null },
      ],
      [{ id: ANA, displayName: "Ana Ruiz" }],
    );
    expect(names.get("1")).toEqual({ name: "Ana Ruiz", confirmed: true });
    expect(names.get("2")).toEqual({ name: "Guest", confirmed: false });
    expect(names.get("3")).toEqual({ name: "Someone", confirmed: false });
  });

  it("says how a speaker was mapped", () => {
    const participants = [{ id: BEN, displayName: "Ben" }];
    expect(
      mappingNote(
        {
          participantId: BEN,
          mappedBy: "identity",
          suggestedParticipantId: null,
        },
        participants,
      ),
    ).toBe("Matched by their email address");
    expect(
      mappingNote(
        {
          participantId: BEN,
          mappedBy: "user-1",
          suggestedParticipantId: null,
        },
        participants,
      ),
    ).toBe("Mapped by hand");
    expect(
      mappingNote(
        { participantId: null, mappedBy: null, suggestedParticipantId: BEN },
        participants,
      ),
    ).toBe("Perhaps Ben (same name)");
    expect(
      mappingNote(
        { participantId: null, mappedBy: null, suggestedParticipantId: null },
        participants,
      ),
    ).toBeNull();
  });

  it("links a transcript in its meeting's scope", () => {
    expect(
      transcriptPath(
        { organizationId: ORG, projectId: PROJECT, id: MEETING },
        "t",
      ),
    ).toBe(
      `/orgs/${ORG}/projects/${PROJECT}/meetings/${MEETING}/transcripts/t`,
    );
    expect(transcriptDownloadHref(ORG, MEETING, "t", "json")).toBe(
      `/orgs/${ORG}/meetings/${MEETING}/transcripts/t/download?format=json`,
    );
  });
});

describe("the Recall.ai connection", () => {
  it("checks the form", () => {
    expect(
      recallConnectionOf({
        region: "eu-central-1",
        apiKey: " key-12345678 ",
        webhookSecret: "whsec_abc123",
      }),
    ).toEqual({
      request: {
        region: "eu-central-1",
        apiKey: "key-12345678",
        webhookSecret: "whsec_abc123",
      },
    });
    expect(recallConnectionOf({ region: "mars" })).toHaveProperty("error");
    expect(
      recallConnectionOf({ region: "us-east-1", apiKey: "short" }),
    ).toHaveProperty("error");
    expect(
      recallConnectionOf({
        region: "us-east-1",
        apiKey: "key-12345678",
        webhookSecret: "secret",
      }),
    ).toHaveProperty("error");
  });
});

describe("a transcript's page", () => {
  it("reads ?after= as an ordinal", () => {
    expect(afterOf(undefined)).toBeNull();
    expect(afterOf("12")).toBe(12);
    expect(afterOf(["3", "4"])).toBe(3);
    expect(afterOf("-1")).toBeNull();
    expect(afterOf("x")).toBeNull();
  });
});
