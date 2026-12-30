"use client";

import "@copilotkit/react-core/v2/styles.css";

import {
  CopilotChat,
  CopilotChatAssistantMessage,
  CopilotChatUserMessage,
  CopilotKitProvider,
  defineToolCallRenderer,
  useAgent,
  useCopilotKit,
  type CopilotChatAssistantMessageProps,
  type CopilotChatUserMessageProps,
} from "@copilotkit/react-core/v2";
import { useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";

import type { DiscussionRequest } from "@/lib/sessions";

import { useSessionRunEvents } from "@/app/components/session-run-events";
import type {
  AgentSessionMessage,
  DeliberationRound,
  SessionAuthor,
  SessionMember,
} from "@/lib/api";
import {
  authorLabel,
  authorsOf,
  copilotKitPath,
  DISCUSSION_REQUESTS,
  roundsOfMessages,
  SESSION_HEADER,
} from "@/lib/sessions";

import type { ProjectRef } from "../../actions";

/** The one agent CopilotKit talks to on this page: the session. */
const AGENT_ID = "session";

/** Who wrote each message, how to name them, and the round an answer is in. */
const Authors = createContext<{
  authors: ReadonlyMap<string, SessionAuthor>;
  label: (author: SessionAuthor) => string;
  roundOf: (messageId: string) => number | null;
  /** Who is reading: their own messages need no name. */
  me: string;
}>({ authors: new Map(), label: () => "", roundOf: () => null, me: "" });

/**
 * The conversation, on CopilotKit (`docs/interaction.md`): its runtime is
 * Iris's (`lib/copilotkit.ts`, at `…/copilotkit`), which reads the stored
 * conversation from Hephaestus and runs the session's endpoint there with the
 * person's token, so the browser never sees a token or Hephaestus. Each
 * message shows who wrote it: Hephaestus announces them with
 * `message-author` events. In a council session the person can address a
 * member directly (`forwardedProps.memberAgentId`, through the provider's
 * `properties`), and, where the council holds rounds, ask the facilitator
 * for another round or to stop the discussion (`forwardedProps.discussion`).
 */
export function SessionChat({
  project,
  sessionId,
  initial,
  rounds = [],
  discussion = null,
  agentName,
  members,
  ended,
  people = [],
  me,
}: {
  project: ProjectRef;
  sessionId: string;
  initial: AgentSessionMessage[];
  /** A council session's rounds so far. */
  rounds?: DeliberationRound[];
  /** Where the council holds rounds: how many are left. */
  discussion?: { roundsLeft: number } | null;
  agentName: string;
  members: SessionMember[];
  ended: boolean;
  /** A meeting's session: its people, each message named by its writer. */
  people?: { userId: string; name: string }[];
  /** The person reading (their Pistis `sub`). */
  me: string;
}) {
  const [addressed, setAddressed] = useState("");
  const [failure, setFailure] = useState<string | null>(null);

  return (
    <section className="space-y-3">
      <CopilotKitProvider
        runtimeUrl={copilotKitPath(project)}
        headers={{ [SESSION_HEADER]: sessionId }}
        agentId={AGENT_ID}
        properties={addressed ? { memberAgentId: addressed } : {}}
        renderToolCalls={TOOL_RENDERERS}
        showDevConsole={false}
        enableInspector={false}
      >
        <Conversation
          sessionId={sessionId}
          initial={initial}
          rounds={rounds}
          agentName={agentName}
          members={members}
          ended={ended}
          people={people}
          me={me}
          onFailure={setFailure}
        />
        {discussion && !ended && (
          <DiscussionControls
            roundsLeft={discussion.roundsLeft}
            onFailure={setFailure}
          />
        )}
      </CopilotKitProvider>
      {failure && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {failure}
        </p>
      )}
      {members.length > 0 && !ended && (
        <label className="block text-sm">
          To{" "}
          <select
            value={addressed}
            onChange={(event) => setAddressed(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          >
            <option value="">The facilitator</option>
            {members.map((member) => (
              <option key={member.agentId} value={member.agentId}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}

/**
 * Asking the facilitator for another round, or to stop the discussion: a
 * short message from the person, sent with the request
 * (`forwardedProps.discussion`), which Hephaestus checks and puts in the
 * facilitator's instructions.
 */
function DiscussionControls({
  roundsLeft,
  onFailure,
}: {
  roundsLeft: number;
  onFailure: (message: string | null) => void;
}) {
  const { agent } = useAgent({ agentId: AGENT_ID });
  const { copilotkit } = useCopilotKit();
  const [sending, setSending] = useState<DiscussionRequest | null>(null);
  const busy = sending !== null || agent.isRunning;
  const ask = async (request: DiscussionRequest, message: string) => {
    setSending(request);
    onFailure(null);
    try {
      agent.addMessage({
        id: crypto.randomUUID(),
        role: "user",
        content: message,
      });
      await copilotkit.runAgent({
        agent,
        forwardedProps: { discussion: request },
      });
    } catch {
      // The run's own error events say what went wrong.
    } finally {
      setSending(null);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 p-2 text-sm dark:border-zinc-800">
      <span className="text-zinc-500">The discussion:</span>
      {DISCUSSION_REQUESTS.map(({ request, label, message }) => {
        const unavailable = request === "another_round" && roundsLeft === 0;
        return (
          <button
            key={request}
            type="button"
            disabled={busy || unavailable}
            title={
              unavailable ? "This session has had all its rounds." : undefined
            }
            onClick={() => void ask(request, message)}
            className="rounded-md border border-zinc-300 px-2 py-1 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
          >
            {sending === request ? `${label}…` : label}
          </button>
        );
      })}
      <span className="text-xs text-zinc-500">
        {roundsLeft === 1 ? "1 round left" : `${roundsLeft} rounds left`}
      </span>
    </div>
  );
}

/** The chat, and who wrote each message (inside the provider). */
function Conversation({
  sessionId,
  initial,
  rounds,
  agentName,
  members,
  ended,
  people,
  me,
  onFailure,
}: {
  sessionId: string;
  initial: AgentSessionMessage[];
  rounds: DeliberationRound[];
  agentName: string;
  members: SessionMember[];
  ended: boolean;
  people: { userId: string; name: string }[];
  me: string;
  onFailure: (message: string | null) => void;
}) {
  const router = useRouter();
  const [authors, setAuthors] = useState(() => authorsOf(initial));
  const [messageRounds, setMessageRounds] = useState(() =>
    roundsOfMessages(initial),
  );
  const [roundNumbers, setRoundNumbers] = useState(
    () => new Map(rounds.map((round) => [round.id, round.number])),
  );
  useSessionRunEvents(AGENT_ID, {
    onAuthor: (messageId, author, roundId) => {
      setAuthors((current) => new Map(current).set(messageId, author));
      if (roundId) {
        setMessageRounds((current) => new Map(current).set(messageId, roundId));
      }
    },
    onRound: (roundId, number) =>
      setRoundNumbers((current) => new Map(current).set(roundId, number)),
    onFailure,
    // The stored conversation and the session's state (members invited).
    onFinalized: () => router.refresh(),
  });
  const context = {
    authors,
    label: (author: SessionAuthor) =>
      authorLabel(author, { agent: agentName, members, people, me }),
    me,
    roundOf: (messageId: string) => {
      const roundId = messageRounds.get(messageId);
      return roundId ? (roundNumbers.get(roundId) ?? null) : null;
    },
  };
  return (
    <Authors.Provider value={context}>
      <div className="h-[60vh] min-h-96 overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
        <CopilotChat
          agentId={AGENT_ID}
          threadId={sessionId}
          messageView={{
            assistantMessage: AuthoredAssistant,
            userMessage: AuthoredUser,
          }}
          labels={{
            chatInputPlaceholder: ended
              ? "This session has ended."
              : "Write a message",
          }}
          {...(ended ? { input: Ended } : {})}
        />
      </div>
    </Authors.Provider>
  );
}

/** An assistant message, with who wrote it above it; members' stand out. */
function AuthoredAssistantMessage(props: CopilotChatAssistantMessageProps) {
  const { authors, label, roundOf } = useContext(Authors);
  const author = authors.get(props.message.id);
  const round = roundOf(props.message.id);
  return (
    <div
      className={
        author?.kind === "member"
          ? "rounded-md border-l-4 border-amber-400 pl-2"
          : undefined
      }
    >
      {author && (
        <p className="mb-1 text-xs font-medium text-zinc-500">
          {round ? `Round ${round} · ` : ""}
          {label(author)}
        </p>
      )}
      <CopilotChatAssistantMessage {...props} />
    </div>
  );
}

/** The slot's type wants the default's sub-components too; it only renders it. */
const AuthoredAssistant =
  AuthoredAssistantMessage as unknown as typeof CopilotChatAssistantMessage;

/** A person's message: in a meeting's session, someone else's is named. */
function AuthoredUserMessage(props: CopilotChatUserMessageProps) {
  const { authors, label, me } = useContext(Authors);
  const author = authors.get(props.message.id);
  return (
    <div>
      {author?.userId && author.userId !== me && (
        <p className="mb-1 text-right text-xs font-medium text-zinc-500">
          {label(author)}
        </p>
      )}
      <CopilotChatUserMessage {...props} />
    </div>
  );
}

/** As for the assistant's: the slot's type wants the default's sub-components. */
const AuthoredUser =
  AuthoredUserMessage as unknown as typeof CopilotChatUserMessage;

/** In place of the message box, once the session has ended. */
function Ended() {
  return (
    <p className="p-3 text-sm text-zinc-600 dark:text-zinc-400">
      This session has ended. Start a new one to carry on.
    </p>
  );
}

/** Tool calls, folded: the council's own in words, any other by name. */
const TOOL_RENDERERS = [
  defineToolCallRenderer({
    name: "*",
    render: ({ name, args, status, result }) => (
      <details className="my-1 text-xs text-zinc-600 dark:text-zinc-400">
        <summary className="cursor-pointer">
          {name === "ask_member"
            ? "Asked a member"
            : name === "invite_members"
              ? "Invited members"
              : name === "start_round"
                ? "Started a round"
                : name === "conclude_round"
                  ? "Concluded the round"
                  : name === "propose_plan"
                    ? "Proposed a plan"
                    : name === "set_mode"
                      ? "Changed the way of working"
                      : name === "record_decision"
                        ? "Recorded a decision"
                        : name === "write_synthesis"
                          ? "Wrote a synthesis"
                          : `Used ${name}`}
          {status === "complete" ? "" : "…"}
        </summary>
        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all">
          {JSON.stringify(args, null, 2)}
        </pre>
        {result !== undefined && (
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all">
            {typeof result === "string"
              ? result
              : JSON.stringify(result, null, 2)}
          </pre>
        )}
      </details>
    ),
  }),
];
