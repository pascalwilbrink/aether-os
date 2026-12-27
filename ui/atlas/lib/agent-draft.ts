/**
 * The "Create an agent" wizard: what's filled in across its steps, what each
 * step needs before going on, and the Agora request it turns into (an agent,
 * then its first version). Shared by the browser (the steps) and the Server
 * Function (which checks again). Tested (`agent-draft.test.ts`).
 */

export const AGENT_STEPS = [
  { key: "identity", label: "Identity" },
  { key: "configuration", label: "Configuration" },
  { key: "capabilities", label: "Capabilities" },
  { key: "availability", label: "Availability" },
  { key: "review", label: "Review" },
] as const;

export type AgentStep = (typeof AGENT_STEPS)[number]["key"];

/** Hephaestus's agent runtime (Mastra), the one every version uses for now. */
export const DEFAULT_RUNTIME_PROVIDER = "mastra";

export interface AgentDraft {
  name: string;
  description: string;
  /** What it's responsible for: only seeds the instructions. */
  purpose: string;
  /** `provider/model`, from Pylon's catalogue. */
  model: string;
  temperature: string;
  maxTokens: string;
  instructions: string;
  executionMode: "standard" | "coding";
  sandboxRequired: boolean;
  networkAccess: "none" | "restricted";
  /** Hosts a restricted sandbox may reach, separated by spaces, commas or lines. */
  allowedHosts: string;
  /** One of Hephaestus's images; empty for its default. */
  sandboxImage: string;
  /** MiB; empty for Hephaestus's defaults. */
  sandboxMemoryMb: string;
  sandboxWorkspaceMb: string;
  /** How many steps a task's run may take; empty for the default (20). */
  maxSteps: string;
  /** How its runs use the organization's vocabulary (Episteme's concepts). */
  vocabulary: Vocabulary;
  /** The policy set version pinned (Themis), carried over from version to version. */
  policySetVersionId: string | null;
  capabilities: string[];
  /** Tool servers by name (all their tools). */
  toolServers: string[];
  /** Skills by name, pinned at the version given. */
  skills: { name: string; version: string }[];
  /** Publish the first version at once (it can run), or keep it a draft. */
  publish: boolean;
}

/** Agora's `runtime.vocabulary` (`../../episteme/CLAUDE.md`, Concepts). */
export type Vocabulary = "none" | "tools" | "brief" | "glossary";

/** Each setting in words, for the form and the version's page. */
export const VOCABULARY_LABELS: Record<
  Vocabulary,
  { title: string; detail: string }
> = {
  tools: {
    title: "Look terms up",
    detail: "The define_term and related_concepts tools (the default)",
  },
  brief: {
    title: "Look up, and the brief's terms",
    detail: "The tools, and the definitions of terms the task's brief uses",
  },
  glossary: {
    title: "The whole glossary",
    detail: "Every concept's definition in its prompt, no tools",
  },
  none: { title: "None", detail: "Neither the tools nor definitions" },
};

export const emptyDraft = (): AgentDraft => ({
  name: "",
  description: "",
  purpose: "",
  model: "",
  temperature: "",
  maxTokens: "",
  instructions: "",
  executionMode: "standard",
  sandboxRequired: false,
  networkAccess: "none",
  allowedHosts: "",
  sandboxImage: "",
  sandboxMemoryMb: "",
  sandboxWorkspaceMb: "",
  maxSteps: "",
  vocabulary: "tools",
  policySetVersionId: null,
  capabilities: [],
  toolServers: [],
  skills: [],
  publish: true,
});

/** A first draft of the instructions, from the name, description and purpose. */
export function defaultInstructions(
  draft: Pick<AgentDraft, "name" | "description" | "purpose">,
) {
  const parts = [
    `You are ${draft.name.trim() || "an agent"} of this organization.`,
    draft.description.trim(),
    draft.purpose.trim()
      ? `You're responsible for: ${draft.purpose.trim()}`
      : "",
  ].filter(Boolean);
  return parts.join("\n\n");
}

const HOST =
  /^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const hostsOf = (text: string) => [
  ...new Set(
    text
      .split(/[\s,]+/)
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  ),
];

/** What a step still needs before going on, or null. */
export function stepError(draft: AgentDraft, step: AgentStep): string | null {
  if (step === "identity") {
    if (!draft.name.trim()) return "Give the agent a name.";
    if (draft.name.trim().length > 200)
      return "The name is at most 200 characters.";
    if (draft.description.length > 2000)
      return "The description is at most 2000 characters.";
  }
  if (step === "configuration") {
    const slash = draft.model.indexOf("/");
    if (slash < 1 || slash === draft.model.length - 1) return "Choose a model.";
    if (!draft.instructions.trim()) return "Write the agent's instructions.";
    if (draft.temperature.trim()) {
      const t = Number(draft.temperature);
      if (!Number.isFinite(t) || t < 0 || t > 2)
        return "Temperature is a number from 0 to 2.";
    }
    if (draft.maxTokens.trim()) {
      const n = Number(draft.maxTokens);
      if (!Number.isInteger(n) || n < 1)
        return "Max tokens is a whole number above 0.";
    }
    if (draft.maxSteps.trim()) {
      const n = Number(draft.maxSteps);
      if (!Number.isInteger(n) || n < 1 || n > 200)
        return "Steps are a whole number from 1 to 200.";
    }
    if (draft.sandboxRequired) {
      for (const [text, what, least] of [
        [draft.sandboxMemoryMb, "memory", 64],
        [draft.sandboxWorkspaceMb, "workspace", 16],
      ] as const) {
        if (!text.trim()) continue;
        const n = Number(text);
        if (!Number.isInteger(n) || n < least) {
          return `The sandbox's ${what} is a whole number of MiB, at least ${least}.`;
        }
      }
    }
    if (draft.networkAccess === "restricted") {
      if (!draft.sandboxRequired)
        return "Network access is for a sandbox: require one, or choose no network.";
      const invalid = hostsOf(draft.allowedHosts).find(
        (host) => !HOST.test(host),
      );
      if (invalid)
        return `"${invalid}" isn't a host name (e.g. api.example.com, or *.example.com).`;
    }
  }
  return null;
}

/** The first step with something missing, or null when all are done. */
export function firstIncompleteStep(draft: AgentDraft): AgentStep | null {
  return (
    AGENT_STEPS.map((s) => s.key).find(
      (step) => stepError(draft, step) !== null,
    ) ?? null
  );
}

export interface AgentRequest {
  agent: { name: string; description: string };
  version: {
    instructions: string;
    model: {
      provider: string;
      model: string;
      temperature?: number;
      maxTokens?: number;
    };
    capabilities: string[];
    tools: { name: string; enabled: boolean }[];
    skills: { name: string; version: string; enabled: boolean }[];
    runtime: {
      provider: string;
      executionMode: "standard" | "coding";
      sandboxRequired: boolean;
      networkAccess?: "none" | "restricted";
      allowedHosts?: string[];
      maxSteps?: number;
      vocabulary?: Vocabulary;
      sandboxImage?: string;
      sandboxMemoryMb?: number;
      sandboxWorkspaceMb?: number;
    };
    policySetVersionId?: string;
  };
  publish: boolean;
}

/** Agora's requests for the draft, or the first step's problem. */
export function agentRequest(
  draft: AgentDraft,
): { request: AgentRequest } | { error: string; step: AgentStep } {
  const incomplete = firstIncompleteStep(draft);
  if (incomplete)
    return { error: stepError(draft, incomplete)!, step: incomplete };
  const slash = draft.model.indexOf("/");
  const model: AgentRequest["version"]["model"] = {
    provider: draft.model.slice(0, slash),
    model: draft.model.slice(slash + 1),
  };
  if (draft.temperature.trim()) model.temperature = Number(draft.temperature);
  if (draft.maxTokens.trim()) model.maxTokens = Number(draft.maxTokens);
  const runtime: AgentRequest["version"]["runtime"] = {
    provider: DEFAULT_RUNTIME_PROVIDER,
    executionMode: draft.executionMode,
    sandboxRequired: draft.sandboxRequired,
  };
  if (draft.maxSteps.trim()) runtime.maxSteps = Number(draft.maxSteps);
  if (draft.vocabulary !== "tools") runtime.vocabulary = draft.vocabulary;
  if (draft.sandboxRequired) {
    if (draft.networkAccess === "restricted") {
      runtime.networkAccess = "restricted";
      runtime.allowedHosts = hostsOf(draft.allowedHosts);
    }
    if (draft.sandboxImage.trim())
      runtime.sandboxImage = draft.sandboxImage.trim();
    if (draft.sandboxMemoryMb.trim())
      runtime.sandboxMemoryMb = Number(draft.sandboxMemoryMb);
    if (draft.sandboxWorkspaceMb.trim()) {
      runtime.sandboxWorkspaceMb = Number(draft.sandboxWorkspaceMb);
    }
  }
  return {
    request: {
      agent: { name: draft.name.trim(), description: draft.description.trim() },
      version: {
        instructions: draft.instructions.trim(),
        model,
        capabilities: [
          ...new Set(draft.capabilities.map((c) => c.trim()).filter(Boolean)),
        ],
        tools: [...new Set(draft.toolServers)].map((name) => ({
          name,
          enabled: true,
        })),
        skills: draft.skills.map((skill) => ({ ...skill, enabled: true })),
        runtime,
        ...(draft.policySetVersionId
          ? { policySetVersionId: draft.policySetVersionId }
          : {}),
      },
      publish: draft.publish,
    },
  };
}

/** A draft that starts from an existing version, for writing the next one. */
export function draftFromVersion(
  agent: { name: string; description: string },
  version: {
    instructions: string;
    model: {
      provider: string;
      model: string;
      temperature?: number;
      maxTokens?: number;
    };
    capabilities: string[];
    tools: { name: string; enabled: boolean }[];
    skills: { name: string; version: string; enabled: boolean }[];
    runtime: {
      executionMode: "standard" | "coding";
      sandboxRequired: boolean;
      networkAccess?: "none" | "restricted";
      allowedHosts?: string[];
      maxSteps?: number;
      vocabulary?: Vocabulary;
      sandboxImage?: string;
      sandboxMemoryMb?: number;
      sandboxWorkspaceMb?: number;
    };
    policySetVersionId?: string | null;
  } | null,
): AgentDraft {
  const draft = {
    ...emptyDraft(),
    name: agent.name,
    description: agent.description,
  };
  if (!version) return draft;
  return {
    ...draft,
    model: `${version.model.provider}/${version.model.model}`,
    temperature: version.model.temperature?.toString() ?? "",
    maxTokens: version.model.maxTokens?.toString() ?? "",
    instructions: version.instructions,
    executionMode: version.runtime.executionMode,
    sandboxRequired: version.runtime.sandboxRequired,
    networkAccess: version.runtime.networkAccess ?? "none",
    allowedHosts: (version.runtime.allowedHosts ?? []).join(", "),
    sandboxImage: version.runtime.sandboxImage ?? "",
    sandboxMemoryMb: version.runtime.sandboxMemoryMb?.toString() ?? "",
    sandboxWorkspaceMb: version.runtime.sandboxWorkspaceMb?.toString() ?? "",
    maxSteps: version.runtime.maxSteps?.toString() ?? "",
    vocabulary: version.runtime.vocabulary ?? "tools",
    policySetVersionId: version.policySetVersionId ?? null,
    capabilities: version.capabilities,
    toolServers: version.tools.filter((t) => t.enabled).map((t) => t.name),
    skills: version.skills
      .filter((s) => s.enabled)
      .map(({ name, version }) => ({ name, version })),
  };
}

export interface EditPlan {
  /** The name or description changed: `PUT` the agent. */
  rename: boolean;
  /** The configuration changed (or there's no version yet): a new version. */
  newVersion: boolean;
  /** Nothing in the configuration changed, but its draft is to be published. */
  publishCurrent: boolean;
}

/**
 * What saving an edited agent does, comparing the draft with the one the
 * current version gives (`draftFromVersion`); null when nothing changed.
 */
export function editPlan(
  current: AgentDraft,
  /** The current version's status; null without any version. */
  currentStatus: "draft" | "published" | "deprecated" | null,
  edited: AgentDraft,
): EditPlan | null {
  const rename =
    current.name.trim() !== edited.name.trim() ||
    current.description.trim() !== edited.description.trim();
  const versionOf = (draft: AgentDraft) => {
    const result = agentRequest(draft);
    return "request" in result ? JSON.stringify(result.request.version) : null;
  };
  const newVersion =
    currentStatus === null || versionOf(current) !== versionOf(edited);
  const publishCurrent =
    !newVersion && edited.publish && currentStatus === "draft";
  return rename || newVersion || publishCurrent
    ? { rename, newVersion, publishCurrent }
    : null;
}
