import { describe, expect, it } from "vitest";

import type { AgentSessionMessage, SessionMember } from "./api";
import {
  aguiMessagesOf,
  authorEvent,
  authorLabel,
  authorsOf,
  isRefusal,
  participationLabel,
  roundEvent,
  roundsOfMessages,
  roundStatus,
  sessionModeChoices,
  sessionModeLabel,
  runFailureMessage,
  sessionEventOf,
  sessionRunBody,
} from "./sessions";

const facilitator = {
  kind: "facilitator" as const,
  agentId: "f",
  agentVersionId: "f-1",
  userId: null,
};
const architect = {
  kind: "member" as const,
  agentId: "a",
  agentVersionId: "a-1",
  userId: null,
};
const members: SessionMember[] = [
  {
    agentId: "a",
    agentVersionId: "a-1",
    name: "Architect",
    participation: "required",
    role: "design",
    when: null,
    invited: true,
  },
  {
    agentId: "s",
    agentVersionId: "s-1",
    name: "Security",
    participation: "conditional",
    role: null,
    when: "Anything about login",
    invited: false,
  },
];

const stored: AgentSessionMessage[] = [
  {
    id: "u-1",
    role: "user",
    author: { kind: "user", agentId: null, agentVersionId: null, userId: null },
    content: "Hi",
    toolCalls: [],
    toolCallId: null,
    roundId: null,
    createdAt: "2026-11-24T10:00:00Z",
  },
  {
    id: "a-1",
    role: "assistant",
    author: {
      kind: "agent",
      agentId: "x",
      agentVersionId: "x-1",
      userId: null,
    },
    content: "",
    toolCalls: [{ id: "c-1", name: "search_knowledge", arguments: "{}" }],
    toolCallId: null,
    roundId: null,
    createdAt: "2026-11-24T10:00:01Z",
  },
  {
    id: "t-1",
    role: "tool",
    author: {
      kind: "agent",
      agentId: "x",
      agentVersionId: "x-1",
      userId: null,
    },
    content: '{"results":[]}',
    toolCalls: [],
    toolCallId: "c-1",
    roundId: null,
    createdAt: "2026-11-24T10:00:02Z",
  },
];

describe("the stored conversation", () => {
  it("becomes the agent's AG-UI messages, tool results after their calls", () => {
    expect(aguiMessagesOf(stored)).toEqual([
      { id: "u-1", role: "user", content: "Hi" },
      {
        id: "a-1",
        role: "assistant",
        content: "",
        toolCalls: [
          {
            id: "c-1",
            type: "function",
            function: { name: "search_knowledge", arguments: "{}" },
          },
        ],
      },
      { id: "t-1", role: "tool", content: '{"results":[]}', toolCallId: "c-1" },
    ]);
  });

  it("leaves out a tool result without its call", () => {
    expect(aguiMessagesOf([{ ...stored[2], toolCallId: null }])).toEqual([]);
  });

  it("knows who wrote each message", () => {
    expect(authorsOf(stored).get("a-1")).toEqual(stored[1].author);
  });
});

describe("authors announced in a run", () => {
  it("reads message-author events and ignores other custom events", () => {
    expect(
      authorEvent({
        name: "message-author",
        value: { messageId: "m", author: architect },
      }),
    ).toEqual({ messageId: "m", author: architect, roundId: null });
    expect(
      authorEvent({
        name: "message-author",
        value: { messageId: "m", author: architect, roundId: "r-1" },
      }),
    ).toEqual({ messageId: "m", author: architect, roundId: "r-1" });
    expect(
      authorEvent({
        name: "other",
        value: { messageId: "m", author: architect },
      }),
    ).toBeNull();
    expect(authorEvent({ name: "message-author", value: {} })).toBeNull();
  });
});

describe("deliberation rounds", () => {
  it("knows each stored answer's round", () => {
    expect(
      roundsOfMessages([
        stored[0],
        { ...stored[1], id: "m-r", roundId: "r-1" },
      ]),
    ).toEqual(new Map([["m-r", "r-1"]]));
  });

  it("reads rounds starting and concluding, and nothing else", () => {
    expect(
      roundEvent({
        name: "round-started",
        value: { roundId: "r-1", number: 1, question: "Q?" },
      }),
    ).toEqual({ roundId: "r-1", number: 1 });
    expect(
      roundEvent({
        name: "round-concluded",
        value: { roundId: "r-1", number: 1, conclusion: "Yes." },
      }),
    ).toEqual({ roundId: "r-1", number: 1 });
    expect(
      roundEvent({
        name: "message-author",
        value: { roundId: "r-1", number: 1 },
      }),
    ).toBeNull();
    expect(roundEvent({ name: "round-started", value: {} })).toBeNull();
  });

  it("says how a round ended", () => {
    expect(roundStatus({ status: "open", conclusion: null })).toBe("Under way");
    expect(roundStatus({ status: "concluded", conclusion: "Yes." })).toBe(
      "Concluded",
    );
    expect(roundStatus({ status: "concluded", conclusion: null })).toBe(
      "Closed without a conclusion",
    );
  });
});

describe("modes", () => {
  const settings = {
    defaultMode: "facilitated" as const,
    allowDirectInteraction: true,
    allowDiscussion: false,
    allowPlanning: true,
    allowDelegation: true,
    requireSynthesis: true,
  };

  it("offers the modes the council allows", () => {
    expect(sessionModeChoices(settings).map((mode) => mode.role)).toEqual([
      "facilitated",
      "direct",
      "planning",
      "delegation",
    ]);
    expect(
      sessionModeChoices({
        ...settings,
        allowPlanning: false,
        allowDelegation: false,
      }).map((mode) => mode.role),
    ).toEqual(["facilitated", "direct"]);
    expect(sessionModeLabel("discussion")).toBe("Discussion");
    expect(sessionModeLabel("planning")).toBe("Planning");
  });
});

describe("a failed run", () => {
  it("says why Hephaestus refused it, from the problem details in the error", () => {
    expect(
      runFailureMessage({
        message: 'HTTP 409: {"code":"SESSION_BUSY","detail":"Busy."}',
      }),
    ).toBe("The agent is still answering. Wait for it to finish.");
  });

  it("says what a run error means", () => {
    expect(
      runFailureMessage({ message: "Stopped.", code: "RUN_STOPPED" }),
    ).toBe("The answer was stopped.");
    expect(runFailureMessage({ message: "Something broke." })).toBe(
      "Something broke.",
    );
    expect(runFailureMessage({})).toBe("The run failed.");
  });
});

describe("names", () => {
  it("names authors and members' participation", () => {
    const names = { agent: "Planner", members };
    expect(
      authorLabel(
        { kind: "user", agentId: null, agentVersionId: null, userId: null },
        names,
      ),
    ).toBe("You");
    const person = (userId: string) => ({
      kind: "user" as const,
      agentId: null,
      agentVersionId: null,
      userId,
    });
    const meeting = {
      ...names,
      people: [{ userId: "u-2", name: "Grace Hopper" }],
      me: "u-1",
    };
    expect(authorLabel(person("u-1"), meeting)).toBe("You");
    expect(authorLabel(person("u-2"), meeting)).toBe("Grace Hopper");
    expect(authorLabel(person("u-3"), meeting)).toBe("Someone");
    expect(authorLabel(facilitator, names)).toBe("Planner (facilitator)");
    expect(authorLabel(architect, names)).toBe("Architect");
    expect(participationLabel(members[0])).toBe("Always takes part");
    expect(participationLabel(members[1])).toBe(
      "Joins when relevant: Anything about login",
    );
    expect(participationLabel({ ...members[1], invited: true })).toBe(
      "Taking part",
    );
  });
});

describe("a run as Hephaestus takes it", () => {
  it("names the session and keeps only what Hephaestus reads", () => {
    expect(
      sessionRunBody(
        {
          runId: "r",
          messages: [{ id: "u", role: "user", content: "Hi" }],
          tools: [{ name: "open_page" }],
          context: [{ description: "d", value: "v" }],
          state: null,
          forwardedProps: { memberAgentId: "a", copilotkit: { ui: {} } },
        },
        "s",
      ),
    ).toEqual({
      threadId: "s",
      runId: "r",
      messages: [{ id: "u", role: "user", content: "Hi" }],
      tools: [{ name: "open_page" }],
      context: [{ description: "d", value: "v" }],
      forwardedProps: { memberAgentId: "a" },
    });
    const bare = sessionRunBody({ forwardedProps: { copilotkit: {} } }, "s");
    expect(bare).toMatchObject({ threadId: "s", messages: [] });
    expect(bare).not.toHaveProperty("forwardedProps");
    expect(typeof bare.runId).toBe("string");
  });

  it("passes on a request about a council's discussion, and nothing else", () => {
    expect(
      sessionRunBody({ forwardedProps: { discussion: "another_round" } }, "s")
        .forwardedProps,
    ).toEqual({ discussion: "another_round" });
    expect(
      sessionRunBody(
        { forwardedProps: { discussion: "stop", memberAgentId: "a" } },
        "s",
      ).forwardedProps,
    ).toEqual({ memberAgentId: "a", discussion: "stop" });
    expect(
      sessionRunBody({ forwardedProps: { discussion: "louder" } }, "s"),
    ).not.toHaveProperty("forwardedProps");
  });
});

describe("the copilot's session announced", () => {
  it("reads iris-session events, a gone one as null", () => {
    expect(
      sessionEventOf({ name: "iris-session", value: { sessionId: "s" } }),
    ).toEqual({ sessionId: "s" });
    expect(
      sessionEventOf({ name: "iris-session", value: { sessionId: null } }),
    ).toEqual({ sessionId: null });
    expect(
      sessionEventOf({ name: "message-author", value: {} }),
    ).toBeUndefined();
  });

  it("tells a refusal (problem details) from a run error", () => {
    expect(
      isRefusal('HTTP 409: {"code":"SESSION_BUSY","detail":"Busy."}'),
    ).toBe(true);
    expect(isRefusal("The model failed.")).toBe(false);
    expect(isRefusal(undefined)).toBe(false);
  });
});
