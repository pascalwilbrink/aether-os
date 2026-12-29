import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { SessionChat } from "@/app/orgs/[organizationId]/projects/[projectId]/sessions/[sessionId]/session-chat";
import { getAgent } from "@/lib/api/agora";
import {
  getSession,
  listDeliberationRounds,
  listSessionMessages,
} from "@/lib/api/hephaestus";
import { messageOf } from "@/lib/api/messages";

/**
 * A meeting's conversation with agents (its `aether_text` channel's
 * Hephaestus session, `../../docs/synaxis.md`), on the meeting's page: the
 * session's chat, live while the meeting is, read-only once it ended, with a
 * link to the session's own page (its rounds, plans, decisions and
 * syntheses). A session the person can't read says so instead.
 */
export async function MeetingConversation({
  token,
  organizationId,
  projectId,
  sessionId,
  me,
}: {
  token: string;
  organizationId: string;
  projectId: string;
  sessionId: string;
  /** The person reading (their Pistis `sub`). */
  me: string;
}) {
  const sessionPath = `/orgs/${organizationId}/projects/${projectId}/sessions/${sessionId}`;
  const loaded = await loadConversation(
    token,
    organizationId,
    projectId,
    sessionId,
  );
  if ("failed" in loaded) {
    return (
      <section className="space-y-3" id="conversation">
        <h2 className="font-medium">Conversation</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The conversation can’t be shown here: {loaded.failed}{" "}
          <Link href={sessionPath} className="underline">
            Open the session
          </Link>
        </p>
      </section>
    );
  }
  const { session, messages, agent, rounds } = loaded;
  return (
    <section className="space-y-3" id="conversation">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-medium">Conversation</h2>
        <Link href={sessionPath} className="text-sm underline">
          {session.councilId
            ? "Its rounds, plans and decisions"
            : "Open the session"}
        </Link>
      </div>
      <div className="flex h-[32rem] flex-col overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
        <SessionChat
          project={{ organizationId, projectId }}
          sessionId={sessionId}
          initial={messages}
          rounds={rounds}
          agentName={agent?.name ?? "The agent"}
          members={session.members}
          ended={session.status === "ended"}
          people={session.people}
          me={me}
        />
      </div>
    </section>
  );
}

/** The session, its messages, agent and rounds, or why they can't be read. */
async function loadConversation(
  token: string,
  organizationId: string,
  projectId: string,
  sessionId: string,
) {
  try {
    const [session, messages] = await Promise.all([
      getSession(token, organizationId, projectId, sessionId),
      listSessionMessages(token, organizationId, projectId, sessionId),
    ]);
    const [agent, rounds] = await Promise.all([
      getAgent(token, organizationId, session.agentId).catch(() => null),
      session.councilId
        ? listDeliberationRounds(token, organizationId, projectId, sessionId)
        : Promise.resolve([]),
    ]);
    return { session, messages, agent, rounds };
  } catch (error) {
    unstable_rethrow(error);
    return { failed: messageOf(error) };
  }
}
