"use client";

import "@copilotkit/react-core/v2/styles.css";

import {
  CopilotChat,
  CopilotKitProvider,
  CopilotModalHeader,
  CopilotSidebar,
  defineToolCallRenderer,
  useAgentContext,
  useFrontendTool,
  useHumanInTheLoop,
  type CopilotModalHeaderProps,
} from "@copilotkit/react-core/v2";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod";

import { useInlineCopilotSlot, usePageContexts } from "@/app/components/page-context";
import { useSessionRunEvents } from "@/app/components/session-run-events";
import { storeValue, useStoredValue } from "@aether-os/design";
import {
  copilotAgentOf,
  copilotHomeKey,
  copilotHomeOf,
  copilotHref,
  copilotMemoryOf,
  copilotOrganizationHref,
  copilotStorageKey,
  isProjectPath,
  REVIEW_DECISIONS,
  taskDraftHref,
  type CopilotReviewDecision,
  type CopilotTaskAction,
  type CopilotMemory,
  type ProjectRef,
  type TaskDraft,
} from "@/lib/copilot";
import { WRITABLE_TYPES } from "@/lib/knowledge";
import { AGENT_HEADER, copilotKitPath, SESSION_HEADER } from "@/lib/sessions";

import {
  copilotReviewAction,
  copilotTaskAction,
  saveCopilotKnowledgeAction,
} from "./actions";

/** The copilot's agent, as CopilotKit and Iris's runtime know it. */
const AGENT_ID = "session";

export interface CopilotAgentOption {
  id: string;
  name: string;
}

/** A project an organization page's copilot can hold its conversation in. */
export interface CopilotProjectOption {
  id: string;
  name: string;
}

/** On an organization's pages: the project the conversation is held in, and the others to choose from. */
interface CopilotHome {
  projects: CopilotProjectOption[];
  choose: (projectId: string) => void;
}

/** The copilot's agent and what its header needs. */
const CopilotState = createContext<{
  agents: CopilotAgentOption[];
  chosen: string | null;
  choose: (agentId: string) => void;
  restart: () => void;
  sessionHref: string | null;
  failure: string | null;
  home: CopilotHome | null;
  projectId: string;
} | null>(null);

function readMemory(projectId: string): CopilotMemory | null {
  try {
    return copilotMemoryOf(localStorage.getItem(copilotStorageKey(projectId)));
  } catch {
    return null;
  }
}

/**
 * The copilot on every project page (docs/interaction.md, "Built: the
 * copilot"): CopilotKit's sidebar, on Iris's runtime (`lib/copilotkit.ts`),
 * talking to a Hephaestus session with an agent the person picks. The
 * runtime starts the session with the first message and announces it; this
 * browser remembers it per project and names it in every request
 * (`x-iris-session`, with the agent in `x-iris-agent`). It sits beside the
 * page (in its own Suspense boundary: CopilotKit's provider reads the clock
 * as it renders), and pages tell it what the person is looking at
 * (`usePageContext`). It may open pages of the project and draft knowledge
 * and tasks, which the person saves or opens with a click.
 */
export function Copilot({
  agents,
  project,
  home = null,
}: {
  /** Agents with a published version, to talk to. */
  agents: CopilotAgentOption[];
  /** The project the session is held in. */
  project: ProjectRef;
  /** On an organization's pages (`OrganizationCopilot`): the projects it could be held in. */
  home?: CopilotHome | null;
}) {
  const { projectId } = project;
  const pathname = usePathname();
  const memory = copilotMemoryOf(useStoredValue(copilotStorageKey(projectId)));
  const offered = agents;
  const chosen = copilotAgentOf(memory?.agentId, offered);

  // A session's own page has its own chat: no copilot beside it.
  if (/\/sessions\/[^/]+$/.test(pathname)) return null;

  return (
    <CopilotKitProvider
      runtimeUrl={copilotKitPath(project)}
      headers={{
        [SESSION_HEADER]: memory?.sessionId ?? "",
        [AGENT_HEADER]: chosen ?? "",
      }}
      agentId={AGENT_ID}
      renderToolCalls={TOOL_RENDERERS}
      showDevConsole={false}
      enableInspector={false}
    >
      <CopilotPanel
        project={project}
        path={pathname}
        agents={offered}
        chosen={chosen}
        sessionId={memory?.sessionId ?? null}
        home={home}
      />
    </CopilotKitProvider>
  );
}

/**
 * The copilot on an organization's pages outside any project
 * (docs/interaction.md, "The copilot outside projects"): a session belongs
 * to a project (its spend, policies and knowledge), so the conversation is
 * held in a project the person picks, remembered per organization
 * (`iris-copilot-home:<organizationId>`), the first they can read to start
 * with. Inside a project, the project's layout has its own.
 */
export function OrganizationCopilot({
  agents,
  projects,
}: {
  agents: CopilotAgentOption[];
  /** Active projects the person can read. */
  projects: CopilotProjectOption[];
}) {
  const { organizationId } = useParams<{ organizationId: string }>();
  const pathname = usePathname();
  const stored = useStoredValue(copilotHomeKey(organizationId));
  const projectId = copilotHomeOf(stored, projects);
  if (!projectId || isProjectPath(pathname)) return null;
  return (
    <Copilot
      key={projectId}
      agents={agents}
      project={{ organizationId, projectId }}
      home={{
        projects,
        choose: (chosen) => storeValue(copilotHomeKey(organizationId), chosen),
      }}
    />
  );
}

/** The sidebar, its tools and context, and the session it remembers (inside the provider). */
function CopilotPanel({
  project,
  path,
  agents,
  chosen,
  sessionId,
  home,
}: {
  project: ProjectRef;
  path: string;
  agents: CopilotAgentOption[];
  chosen: string | null;
  sessionId: string | null;
  home: CopilotHome | null;
}) {
  const slot = useInlineCopilotSlot();
  const { projectId } = project;
  const [failure, setFailure] = useState<string | null>(null);
  const remember = (memory: CopilotMemory) =>
    storeValue(copilotStorageKey(projectId), JSON.stringify(memory));
  const forget = (agentId = chosen) => {
    agent.setMessages([]);
    if (agentId) remember({ agentId, sessionId: null });
  };
  const agent = useSessionRunEvents(AGENT_ID, {
    onSession: (started) => {
      const agentId = readMemory(projectId)?.agentId ?? chosen;
      if (agentId) remember({ agentId, sessionId: started });
    },
    onFailure: (message) => {
      if (message?.startsWith("This session has ended")) {
        // Idle too long: the next message starts a new conversation.
        forget();
        setFailure("This conversation has ended: send your message again to start a new one.");
        return;
      }
      setFailure(message);
    },
  });

  const state = {
    agents,
    chosen,
    choose: (agentId: string) => forget(agentId),
    restart: () => forget(),
    sessionHref: sessionId
      ? `/orgs/${project.organizationId}/projects/${projectId}/sessions/${sessionId}`
      : null,
    failure,
    home,
    projectId,
  };
  const labels = {
    modalHeaderTitle: "Copilot",
    chatInputPlaceholder: home ? "Ask about this organization" : "Ask about this project",
    welcomeMessageText: home
      ? "Ask about what you're looking at, or about the project this conversation is held in. I can open pages, and draft knowledge and tasks in that project for you to save."
      : "Ask about what you're looking at: why a task failed, what the project decided, what to do next. I can open pages, draft knowledge and tasks for you to save, and propose cancelling or retrying a task or deciding on its drafts, for you to confirm.",
  };

  return (
    <CopilotState.Provider value={state}>
      <CopilotTools project={project} organizationWide={home !== null} />
      <PageContext
        organizationId={project.organizationId}
        projectId={projectId}
        path={path}
        scope={home ? "organization" : "project"}
      />
      {slot ? (
        // The page has a place for it (the task page): the same
        // conversation there, instead of in the sidebar.
        createPortal(
          <div className="flex h-[32rem] flex-col overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
            <div className="border-b border-zinc-200 py-2 dark:border-zinc-800">
              <CopilotControls />
            </div>
            <div className="min-h-0 flex-1">
              <CopilotChat
                agentId={AGENT_ID}
                threadId={`copilot:${projectId}`}
                labels={{
                  chatInputPlaceholder: "Ask about this task",
                  welcomeMessageText: labels.welcomeMessageText,
                }}
              />
            </div>
          </div>,
          slot,
        )
      ) : (
        <CopilotSidebar
          agentId={AGENT_ID}
          threadId={`copilot:${projectId}`}
          header={CopilotHeader}
          defaultOpen={false}
          labels={labels}
        />
      )}
    </CopilotState.Provider>
  );
}

/** What the person is looking at: where they are, and what the page published. */
function PageContext({
  organizationId,
  projectId,
  path,
  scope,
}: {
  organizationId: string;
  projectId: string;
  path: string;
  scope: "organization" | "project";
}) {
  const published = usePageContexts();
  useAgentContext({
    description: "What the person is looking at in Iris: the page, and what it shows",
    value: {
      organizationId,
      projectId,
      path,
      ...(scope === "organization"
        ? {
            note: "The person is on an organization page, outside any project; this conversation is held in the project projectId names, where drafts are saved.",
          }
        : {}),
      ...Object.fromEntries(published.map(({ description, value }) => [description, value])),
    } as never,
  });
  return null;
}

/** The sidebar's header: CopilotKit's, then the agent and the conversation. */
function CopilotHeader(props: CopilotModalHeaderProps) {
  return (
    <div className="border-b border-zinc-200 pb-2 dark:border-zinc-800">
      <CopilotModalHeader {...props} />
      <CopilotControls />
    </div>
  );
}

/** The agent, where the conversation is held, starting over, and why a run failed. */
function CopilotControls() {
  const state = useContext(CopilotState);
  return (
    <>
      {state && (
        <div className="space-y-1 px-4 text-xs text-zinc-600 dark:text-zinc-400">
          <div className="flex flex-wrap items-center gap-2">
            {state.home && <HomePicker />}
            <AgentPicker />
            <button type="button" onClick={state.restart} className="underline">
              New conversation
            </button>
            {state.sessionHref && (
              <Link href={state.sessionHref} className="underline">
                Open as a session
              </Link>
            )}
          </div>
          {state.failure && (
            <p role="alert" className="text-red-700 dark:text-red-300">
              {state.failure}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** On an organization's pages: which project the conversation is held in. */
function HomePicker() {
  const state = useContext(CopilotState);
  const home = state!.home!;
  return (
    <label className="flex items-center gap-1">
      In project
      <select
        value={state!.projectId}
        onChange={(event) => home.choose(event.target.value)}
        className="rounded-md border border-zinc-300 bg-transparent px-1 py-0.5 dark:border-zinc-700"
      >
        {home.projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function AgentPicker() {
  const state = useContext(CopilotState);
  const agents = state!.agents;
  if (agents.length === 0) {
    return <span>No agent has a published version yet.</span>;
  }
  const chosen = state!.chosen;
  return (
    <label className="flex items-center gap-1">
      Agent
      <select
        value={chosen ?? ""}
        onChange={(event) => state!.choose(event.target.value)}
        className="rounded-md border border-zinc-300 bg-transparent px-1 py-0.5 dark:border-zinc-700"
      >
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const KNOWLEDGE_KINDS = WRITABLE_TYPES.map((type) => type.value) as [string, ...string[]];

const openPageArgs = z.object({
  path: z
    .string()
    .describe(
      'A page of this project, relative to it: "" for the project, "tasks/{taskId}", "knowledge", "knowledge/{itemId}", "sessions", "automations", "automations/{automationId}" or "templates/{templateId}"; or with scope "organization", a page of the organization: "" for its home, "projects", "projects/{projectId}", "knowledge", "knowledge/{resourceId}", "work", "work/{workItemId}", "agents", "agents/{agentId}", "councils", "templates" or "notifications".',
    ),
  scope: z
    .enum(["project", "organization"])
    .optional()
    .describe("Whose page it is: this project's (the default), or the organization's."),
});

const knowledgeArgs = z.object({
  type: z.enum(KNOWLEDGE_KINDS).describe("What kind of knowledge it is."),
  title: z.string().describe("A short title."),
  body: z.string().describe("What it says, in Markdown."),
  tags: z.array(z.string()).optional().describe("Tags, if any."),
});

const taskActionArgs = z.object({
  taskId: z.string().describe("The task's ID."),
  title: z.string().optional().describe("The task's title, to show the person."),
  reason: z.string().optional().describe("Why, in a sentence, to show the person."),
});

const reviewArgs = z.object({
  taskId: z.string().describe("The task's ID."),
  artifactId: z.string().describe("The draft's artifactId, from draftsWaitingForReview."),
  title: z.string().optional().describe("The draft's title, to show the person."),
  decision: z.enum(["approve", "request_changes", "reject"]).describe("The decision you propose."),
  comment: z
    .string()
    .optional()
    .describe("The reviewer's comment; required for request_changes: what should change."),
});

const taskArgs = z.object({
  title: z.string().describe("The task's title."),
  description: z.string().optional().describe("What to do and why."),
  expectedOutcome: z.string().optional().describe("What done looks like."),
  requirements: z.array(z.string()).optional().describe("What must be implemented, one each."),
  constraints: z.array(z.string()).optional().describe("Limits on how, one each."),
});

/** What the copilot may do in Iris: each with the person's own click where it changes anything. */
function CopilotTools({
  project,
  organizationWide,
}: {
  project: ProjectRef;
  /** On an organization's pages: the page tool opens its pages by default. */
  organizationWide: boolean;
}) {
  const router = useRouter();

  useFrontendTool(
    {
      name: "open_page",
      description:
        "Opens a page of this project, or of the organization, in Iris for the person, e.g. a task you mentioned. It only navigates.",
      parameters: openPageArgs,
      handler: async ({ path, scope }) => {
        const target =
          (scope ?? (organizationWide ? "organization" : "project")) === "organization"
            ? copilotOrganizationHref(project.organizationId, path)
            : copilotHref(project, path);
        if ("error" in target) return target.error;
        router.push(target.href);
        return `Opened ${target.href}.`;
      },
    },
    [project, router],
  );

  useHumanInTheLoop(
    {
      name: "draft_knowledge",
      description:
        "Drafts a knowledge item for this project (a decision, convention, fact, architecture note or lesson). The person sees it and saves it or not; the result says which.",
      parameters: knowledgeArgs,
      render: (props) => <KnowledgeCard project={project} {...props} />,
    },
    [project],
  );

  useHumanInTheLoop(
    {
      name: "draft_task",
      description:
        "Drafts a task for this project. The person sees it and opens it in the new-task form, where they choose the agent and submit it, or discards it; the result says which. You never create tasks yourself.",
      parameters: taskArgs,
      render: (props) => <TaskCard project={project} {...props} />,
    },
    [project],
  );

  useHumanInTheLoop(
    {
      name: "cancel_task",
      description:
        "Proposes cancelling a task of this project (and everything under it), e.g. the one the person is looking at when its context says canCancel. The person confirms or not; the result says which and the task's status after.",
      parameters: taskActionArgs,
      render: (props) => <TaskActionCard project={project} action="cancel" {...props} />,
    },
    [project],
  );

  useHumanInTheLoop(
    {
      name: "retry_task",
      description:
        "Proposes retrying a failed task of this project (its context says canRetry). The person confirms or not; the result says which and the task's status after.",
      parameters: taskActionArgs,
      render: (props) => <TaskActionCard project={project} action="retry" {...props} />,
    },
    [project],
  );

  useHumanInTheLoop(
    {
      name: "review_draft",
      description:
        "Proposes a decision on one of a task's drafts waiting for review (draftsWaitingForReview in the task's context): approve, request_changes (with a comment saying what should change) or reject. The person sees it, may change the decision and the comment, and confirms or not; the result says what was decided.",
      parameters: reviewArgs,
      render: (props) => <ReviewCard project={project} {...props} />,
    },
    [project],
  );

  return null;
}

type CardProps<T> = {
  args: Partial<T>;
  status: string;
  result?: string;
  respond?: (result: unknown) => Promise<void>;
};

const cardClass =
  "my-2 space-y-2 rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-700";
const smallButton =
  "rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-600 dark:hover:bg-zinc-800";

function KnowledgeCard({
  project,
  args,
  status,
  result,
  respond,
}: CardProps<z.infer<typeof knowledgeArgs>> & { project: ProjectRef }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    const saved = await saveCopilotKnowledgeAction(project, args);
    setSaving(false);
    if ("error" in saved) {
      setError(saved.error);
      return;
    }
    await respond?.({ saved: true, id: saved.id, href: saved.href });
  };
  return (
    <div className={cardClass}>
      <p className="text-xs font-medium text-zinc-500">
        Knowledge draft{args.type ? ` · ${args.type}` : ""}
      </p>
      <p className="font-medium">{args.title ?? "…"}</p>
      <p className="whitespace-pre-wrap">{args.body ?? ""}</p>
      {args.tags?.length ? (
        <p className="text-xs text-zinc-500">Tags: {args.tags.join(", ")}</p>
      ) : null}
      {error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {status === "executing" && respond ? (
        <div className="flex gap-2">
          <button type="button" className={smallButton} disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={saving}
            onClick={() =>
              respond({ saved: false, reason: error ?? "The person discarded it." })
            }
          >
            Discard
          </button>
        </div>
      ) : status === "complete" ? (
        <p className="text-xs text-zinc-500">{outcomeOf(result, "Saved.", "Not saved.")}</p>
      ) : null}
    </div>
  );
}

function TaskCard({
  project,
  args,
  status,
  result,
  respond,
}: CardProps<z.infer<typeof taskArgs>> & { project: ProjectRef }) {
  const router = useRouter();
  const open = async () => {
    router.push(taskDraftHref(project, args as TaskDraft));
    await respond?.({ opened: true });
  };
  return (
    <div className={cardClass}>
      <p className="text-xs font-medium text-zinc-500">Task draft</p>
      <p className="font-medium">{args.title ?? "…"}</p>
      {args.description && <p className="whitespace-pre-wrap">{args.description}</p>}
      {args.requirements?.length ? (
        <ul className="list-disc pl-5">
          {args.requirements.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      {status === "executing" && respond ? (
        <div className="flex gap-2">
          <button type="button" className={smallButton} onClick={open}>
            Open in the new-task form
          </button>
          <button
            type="button"
            className={smallButton}
            onClick={() => respond({ opened: false, reason: "The person discarded it." })}
          >
            Discard
          </button>
        </div>
      ) : status === "complete" ? (
        <p className="text-xs text-zinc-500">
          {outcomeOf(result, "Opened in the new-task form.", "Discarded.")}
        </p>
      ) : null}
    </div>
  );
}

const TASK_ACTION_WORDS: Record<CopilotTaskAction, { label: string; doing: string; done: string }> = {
  cancel: { label: "Cancel the task", doing: "Cancelling…", done: "Cancelled." },
  retry: { label: "Retry the task", doing: "Retrying…", done: "Retried." },
};

function TaskActionCard({
  project,
  action,
  args,
  status,
  result,
  respond,
}: CardProps<z.infer<typeof taskActionArgs>> & {
  project: ProjectRef;
  action: CopilotTaskAction;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = TASK_ACTION_WORDS[action];
  const confirm = async () => {
    setBusy(true);
    const done = await copilotTaskAction(project, action, args);
    setBusy(false);
    if ("error" in done) {
      setError(done.error);
      return;
    }
    router.refresh();
    await respond?.({ done: true, status: done.status, href: done.href });
  };
  const href = args.taskId
    ? `/orgs/${project.organizationId}/projects/${project.projectId}/tasks/${args.taskId}`
    : null;
  return (
    <div className={cardClass}>
      <p className="text-xs font-medium text-zinc-500">
        {action === "cancel" ? "Cancel a task" : "Retry a task"}
      </p>
      <p className="font-medium">
        {href ? (
          <Link href={href} className="underline">
            {args.title ?? "The task"}
          </Link>
        ) : (
          "…"
        )}
      </p>
      {args.reason && <p className="whitespace-pre-wrap">{args.reason}</p>}
      {action === "cancel" && (
        <p className="text-xs text-zinc-500">Its subtasks are cancelled too.</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {status === "executing" && respond ? (
        <div className="flex gap-2">
          <button type="button" className={smallButton} disabled={busy} onClick={confirm}>
            {busy ? words.doing : words.label}
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={busy}
            onClick={() =>
              respond({ done: false, reason: error ?? "The person didn't confirm it." })
            }
          >
            Don&apos;t
          </button>
        </div>
      ) : status === "complete" ? (
        <p className="text-xs text-zinc-500">{outcomeOf(result, words.done, "Not done.")}</p>
      ) : null}
    </div>
  );
}

function ReviewCard({
  project,
  args,
  status,
  result,
  respond,
}: CardProps<z.infer<typeof reviewArgs>> & { project: ProjectRef }) {
  const router = useRouter();
  const [decision, setDecision] = useState<CopilotReviewDecision | null>(null);
  const [comment, setComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The agent's proposal until the person changes it.
  const chosen = decision ?? args.decision ?? "approve";
  const text = comment ?? args.comment ?? "";
  const confirm = async () => {
    setBusy(true);
    const done = await copilotReviewAction(project, {
      ...args,
      decision: chosen,
      comment: text,
    });
    setBusy(false);
    if ("error" in done) {
      setError(done.error);
      return;
    }
    router.refresh();
    await respond?.({
      done: true,
      decision: chosen,
      ...(text.trim() ? { comment: text.trim() } : {}),
      artifactStatus: done.status,
      href: done.href,
    });
  };
  const href = args.taskId
    ? `/orgs/${project.organizationId}/projects/${project.projectId}/tasks/${args.taskId}`
    : null;
  const label = REVIEW_DECISIONS.find((option) => option.value === chosen)?.label ?? "Decide";
  return (
    <div className={cardClass}>
      <p className="text-xs font-medium text-zinc-500">Decide on a draft</p>
      <p className="font-medium">
        {args.title ?? "A draft"}
        {href && (
          <>
            {" · "}
            <Link href={href} className="text-xs font-normal underline">
              its task
            </Link>
          </>
        )}
      </p>
      {status === "executing" && respond ? (
        <>
          <fieldset className="flex flex-wrap gap-3 text-xs">
            <legend className="sr-only">Decision</legend>
            {REVIEW_DECISIONS.map((option) => (
              <label key={option.value} className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`decision-${args.artifactId ?? ""}`}
                  checked={chosen === option.value}
                  onChange={() => setDecision(option.value)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <label className="block text-xs">
            Comment{chosen === "request_changes" ? " (what should change)" : " (optional)"}
            <textarea
              value={text}
              onChange={(event) => setComment(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-zinc-300 bg-transparent p-1 dark:border-zinc-700"
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className={smallButton} disabled={busy} onClick={confirm}>
              {busy ? "Sending…" : label}
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              onClick={() =>
                respond({ done: false, reason: error ?? "The person didn't decide here." })
              }
            >
              Not now
            </button>
          </div>
        </>
      ) : (
        <>
          {args.comment && <p className="whitespace-pre-wrap text-xs">{args.comment}</p>}
          {status === "complete" ? (
            <p className="text-xs text-zinc-500">{reviewOutcome(result)}</p>
          ) : null}
        </>
      )}
    </div>
  );
}

function reviewOutcome(result: string | undefined): string {
  try {
    const value = JSON.parse(result ?? "{}") as { done?: boolean; decision?: string };
    if (!value.done) return "Not decided here.";
    return value.decision === "approve"
      ? "Approved."
      : value.decision === "reject"
        ? "Rejected."
        : "Changes requested.";
  } catch {
    return "Not decided here.";
  }
}

/** A card's answer, in words, from the tool result it gave. */
function outcomeOf(result: string | undefined, yes: string, no: string): string {
  try {
    const value = JSON.parse(result ?? "{}") as {
      saved?: boolean;
      opened?: boolean;
      done?: boolean;
    };
    return value.saved || value.opened || value.done ? yes : no;
  } catch {
    return no;
  }
}

/** The agent's other tool calls (its tool servers, knowledge search), folded. */
const TOOL_RENDERERS = [
  defineToolCallRenderer({
    name: "*",
    render: ({ name, args, status }) => (
      <details className="my-1 text-xs text-zinc-600 dark:text-zinc-400">
        <summary className="cursor-pointer">
          {name === "open_page" ? "Opened a page" : `Used ${name}`}
          {status === "complete" ? "" : "…"}
        </summary>
        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all">
          {JSON.stringify(args, null, 2)}
        </pre>
      </details>
    ),
  }),
];
