import type {
  AgentSession,
  AgentSessionMessage,
  DeliberationRound,
  SessionAuthor,
  SessionMember,
} from "./api";
import type { CouncilVersion } from "./api";

type SessionMode = NonNullable<AgentSession["mode"]>;
type CouncilSettings = CouncilVersion["settings"];

/**
 * Sessions in Iris (docs/interaction.md, docs/councils.md): the stored
 * conversation as CopilotKit's agent starts from it, who wrote each
 * message, and what the page says. Pure, so it can be tested and used in
 * the browser.
 */

/** CopilotKit's runtime for a project's sessions (`…/copilotkit/[[...path]]/route.ts`). */
export const copilotKitPath = (project: {
  organizationId: string;
  projectId: string;
}) =>
  `/orgs/${project.organizationId}/projects/${project.projectId}/copilotkit`;

/** The headers that tell Iris's runtime which session a request is for. */
export const SESSION_HEADER = "x-iris-session";
/** …and, for the copilot, which agent a new session is with. */
export const AGENT_HEADER = "x-iris-agent";

/**
 * The run as Hephaestus takes it (docs/interaction.md): the session as
 * `threadId`, and only what Hephaestus reads: `messages`, `tools`,
 * `context`, `state`, and `memberAgentId` and `discussion` of
 * `forwardedProps` (CopilotKit's own properties stay in Iris).
 */
export function sessionRunBody(
  input: {
    runId?: unknown;
    messages?: unknown;
    tools?: unknown;
    context?: unknown;
    state?: unknown;
    forwardedProps?: unknown;
  },
  sessionId: string,
): Record<string, unknown> {
  const forwarded = input.forwardedProps as
    | { memberAgentId?: unknown; discussion?: unknown }
    | null
    | undefined;
  const memberAgentId = forwarded?.memberAgentId;
  const discussion = isDiscussionRequest(forwarded?.discussion)
    ? forwarded.discussion
    : undefined;
  const props = {
    ...(typeof memberAgentId === "string" && memberAgentId
      ? { memberAgentId }
      : {}),
    ...(discussion ? { discussion } : {}),
  };
  return {
    threadId: sessionId,
    runId:
      typeof input.runId === "string" && input.runId
        ? input.runId
        : crypto.randomUUID(),
    messages: Array.isArray(input.messages) ? input.messages : [],
    ...(Array.isArray(input.tools) ? { tools: input.tools } : {}),
    ...(Array.isArray(input.context) ? { context: input.context } : {}),
    ...(input.state !== undefined && input.state !== null
      ? { state: input.state }
      : {}),
    ...(Object.keys(props).length > 0 ? { forwardedProps: props } : {}),
  };
}

/**
 * What the person can ask of a council's discussion (docs/councils.md,
 * Deliberation rounds): Hephaestus's `forwardedProps.discussion`, with the
 * message Iris sends for it.
 */
export type DiscussionRequest = "another_round" | "stop";

export const DISCUSSION_REQUESTS: {
  request: DiscussionRequest;
  label: string;
  message: string;
}[] = [
  {
    request: "another_round",
    label: "Another round",
    message: "Please hold another round on what's still open.",
  },
  {
    request: "stop",
    label: "Stop the discussion",
    message: "Please stop the discussion and sum up where the council stands.",
  },
];

export function isDiscussionRequest(
  value: unknown,
): value is DiscussionRequest {
  return value === "another_round" || value === "stop";
}

/** The custom event Iris's runtime sends when the copilot's session starts (or is gone: null). */
export const SESSION_EVENT = "iris-session";

/** A `SESSION_EVENT`'s session, or undefined for any other custom event. */
export function sessionEventOf(event: {
  name?: string;
  value?: unknown;
}): { sessionId: string | null } | undefined {
  if (event.name !== SESSION_EVENT) return undefined;
  const sessionId = (event.value as { sessionId?: unknown } | undefined)
    ?.sessionId;
  return { sessionId: typeof sessionId === "string" ? sessionId : null };
}

/** Whether a failed run was refused before it started (problem details), so nothing was kept. */
export function isRefusal(message: string | undefined): boolean {
  const text = message ?? "";
  const body = text.indexOf("{");
  if (body === -1) return false;
  try {
    const problem = JSON.parse(text.slice(body)) as {
      code?: unknown;
      detail?: unknown;
    };
    return (
      typeof problem.code === "string" || typeof problem.detail === "string"
    );
  } catch {
    return false;
  }
}

/** An AG-UI message, as CopilotKit's agent keeps the conversation. */
export type AguiMessage =
  | { id: string; role: "user"; content: string }
  | {
      id: string;
      role: "assistant";
      content: string;
      toolCalls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }[];
    }
  | { id: string; role: "tool"; content: string; toolCallId: string };

/**
 * The stored messages as the agent's starting conversation (AG-UI
 * messages, with Hephaestus's IDs, so a run sends none of them again as
 * new).
 */
export function aguiMessagesOf(
  stored: readonly AgentSessionMessage[],
): AguiMessage[] {
  return stored.flatMap((message): AguiMessage[] => {
    if (message.role === "user") {
      return [{ id: message.id, role: "user", content: message.content }];
    }
    if (message.role === "tool") {
      return message.toolCallId
        ? [
            {
              id: message.id,
              role: "tool",
              content: message.content,
              toolCallId: message.toolCallId,
            },
          ]
        : [];
    }
    return [
      {
        id: message.id,
        role: "assistant",
        content: message.content,
        ...(message.toolCalls.length > 0
          ? {
              toolCalls: message.toolCalls.map((call) => ({
                id: call.id,
                type: "function" as const,
                function: { name: call.name, arguments: call.arguments },
              })),
            }
          : {}),
      },
    ];
  });
}

/** The round each stored member's answer belongs to, by message ID. */
export function roundsOfMessages(
  stored: readonly AgentSessionMessage[],
): Map<string, string> {
  return new Map(
    stored.flatMap((message) =>
      message.roundId ? [[message.id, message.roundId] as const] : [],
    ),
  );
}

/** Who wrote each stored message, by its ID. */
export function authorsOf(
  stored: readonly AgentSessionMessage[],
): Map<string, SessionAuthor> {
  return new Map(stored.map((message) => [message.id, message.author]));
}

/**
 * A `message-author` event (Hephaestus announces each assistant message
 * of a run with one): the message and who wrote it, or null for any other
 * custom event.
 */
export function authorEvent(event: { name?: string; value?: unknown }): {
  messageId: string;
  author: SessionAuthor;
  roundId: string | null;
} | null {
  const value = event.value as
    | { messageId?: unknown; author?: SessionAuthor; roundId?: unknown }
    | undefined;
  return event.name === "message-author" &&
    typeof value?.messageId === "string" &&
    value.author
    ? {
        messageId: value.messageId,
        author: value.author,
        roundId: typeof value.roundId === "string" ? value.roundId : null,
      }
    : null;
}

/**
 * A round starting or concluding in a run (Hephaestus's `round-started` and
 * `round-concluded` events), or null for any other custom event.
 */
export function roundEvent(event: {
  name?: string;
  value?: unknown;
}): { roundId: string; number: number } | null {
  const value = event.value as
    | { roundId?: unknown; number?: unknown }
    | undefined;
  return (event.name === "round-started" || event.name === "round-concluded") &&
    typeof value?.roundId === "string" &&
    typeof value.number === "number"
    ? { roundId: value.roundId, number: value.number }
    : null;
}

/** A round's status, in words. */
export function roundStatus(
  round: Pick<DeliberationRound, "status" | "conclusion">,
): string {
  if (round.status === "open") return "Under way";
  return round.conclusion ? "Concluded" : "Closed without a conclusion";
}

/**
 * What went wrong with a run, for the person: a refusal before it started
 * (Iris's route passes Hephaestus's problem details on, which CopilotKit's
 * agent reports as an HTTP error with the body) or a `RUN_ERROR`.
 */
export function runFailureMessage(error: {
  message?: string;
  code?: string;
}): string {
  const text = error.message ?? "";
  const body = text.indexOf("{");
  if (body !== -1) {
    try {
      const problem = JSON.parse(text.slice(body)) as {
        code?: string;
        detail?: string;
      };
      if (problem.code || problem.detail) {
        return refusalMessage(problem.code, problem.detail ?? "");
      }
    } catch {
      // Not problem details.
    }
  }
  return runErrorMessage({
    message: text || "The run failed.",
    code: error.code ?? "",
  });
}

/** Who wrote a message, as the conversation names them. */
export function authorLabel(
  author: SessionAuthor,
  names: {
    agent: string;
    members: readonly SessionMember[];
    /** A meeting's session: its people, and who is reading. */
    people?: readonly { userId: string; name: string }[];
    me?: string;
  },
): string {
  switch (author.kind) {
    case "user":
      return !author.userId || author.userId === names.me
        ? "You"
        : (names.people?.find((person) => person.userId === author.userId)
            ?.name ?? "Someone");
    case "agent":
      return names.agent;
    case "facilitator":
      return `${names.agent} (facilitator)`;
    case "member":
      return (
        names.members.find((member) => member.agentId === author.agentId)
          ?.name ?? "A member"
      );
  }
}

/** What a run's error code means for the person. */
export function runErrorMessage(error: {
  message: string;
  code: string;
}): string {
  switch (error.code) {
    case "BUDGET_EXHAUSTED":
      return `A budget ran out: ${error.message} Raise it on the project's or the organization's budget page, then try again.`;
    case "RUN_TIMEOUT":
      return "The answer took too long and was stopped. Try a narrower question.";
    case "RUN_STOPPED":
      return "The answer was stopped.";
    case "TOOL_SERVER_UNAVAILABLE":
      return `One of the agent's tool servers couldn't be reached: ${error.message}`;
    default:
      return error.message;
  }
}

/** Why Hephaestus refused a run, for the person. */
export function refusalMessage(
  code: string | undefined,
  detail: string,
): string {
  switch (code) {
    case "SESSION_BUSY":
      return "The agent is still answering. Wait for it to finish.";
    case "SESSION_ENDED":
      return "This session has ended: start a new one to carry on.";
    case "SESSION_MEMBER_INVALID":
    case "SESSION_DISCUSSION_INVALID":
      return detail;
    default:
      return detail || "The message couldn't be sent.";
  }
}

/** The session's status, as a label and colours. */
export function sessionStatus(
  session: Pick<AgentSession, "status" | "endedReason" | "running">,
): {
  label: string;
  classes: string;
} {
  if (session.status === "ended") {
    return {
      label: session.endedReason === "idle" ? "Ended (idle)" : "Ended",
      classes: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    };
  }
  return session.running
    ? {
        label: "Answering",
        classes:
          "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
      }
    : {
        label: "Active",
        classes:
          "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
      };
}

/** How a council session can work, in words (docs/councils.md, Collaboration modes). */
const SESSION_MODES: {
  value: SessionMode;
  label: string;
  hint: string;
  allowed: (settings: CouncilSettings) => boolean;
}[] = [
  {
    value: "facilitated",
    label: "Facilitated",
    hint: "The facilitator answers, asks members and holds rounds",
    allowed: () => true,
  },
  {
    value: "direct",
    label: "Direct",
    hint: "You address members yourself",
    allowed: (settings) => settings.allowDirectInteraction,
  },
  {
    value: "discussion",
    label: "Discussion",
    hint: "Your questions go to the council as deliberation rounds",
    allowed: (settings) => settings.allowDiscussion,
  },
  {
    value: "planning",
    label: "Planning",
    hint: "The council drafts a plan for you to review",
    allowed: (settings) => settings.allowPlanning,
  },
  {
    value: "delegation",
    label: "Delegation",
    hint: "The council follows an approved plan's tasks",
    allowed: (settings) => settings.allowDelegation,
  },
];

/** A session's mode in words. */
export const sessionModeLabel = (mode: SessionMode) =>
  SESSION_MODES.find((entry) => entry.value === mode)?.label ??
  mode.charAt(0).toUpperCase() + mode.slice(1);

/** The modes a council session can switch to: the ones its council version allows. */
export function sessionModeChoices(
  settings: CouncilSettings,
): { role: SessionMode; label: string; hint: string }[] {
  return SESSION_MODES.filter((mode) => mode.allowed(settings)).map(
    ({ value, label, hint }) => ({ role: value, label, hint }),
  );
}

/** A member's participation, in words. */
export function participationLabel(member: SessionMember): string {
  if (member.participation === "required") {
    return "Always takes part";
  }
  if (member.invited) {
    return "Taking part";
  }
  return member.participation === "conditional"
    ? `Joins when relevant${member.when ? `: ${member.when}` : ""}`
    : "Joins when invited";
}
