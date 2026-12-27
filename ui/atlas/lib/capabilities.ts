/**
 * The Capabilities page: the organization's tool servers (Hephaestus) and
 * skills (Agora), with the agents whose published version uses each, and
 * what needs attention (a credential missing, an agent naming a tool server
 * that's gone, a skill pinned behind its latest version or archived).
 * Tested (`capabilities.test.ts`).
 */

/** What an agent's published version takes from tool servers and skills. */
export interface AgentCapabilities {
  id: string;
  name: string;
  version: {
    tools: { name: string; enabled: boolean; tools?: string[] }[];
    skills: { name: string; version: string; enabled: boolean }[];
  };
}

interface ToolServerLike {
  id: string;
  name: string;
  description: string;
  url: string;
  auth: { type: "none" | "header" | "task-token"; headerName: string | null };
  credential: { hint: string; updatedAt: string } | null;
}

export type CredentialState = "not-needed" | "set" | "missing";

export interface ToolServerRow {
  id: string;
  name: string;
  description: string;
  url: string;
  /** How Aether-os signs in to it, in words. */
  auth: string;
  credential: CredentialState;
  /** The credential's last characters, when one is set. */
  hint: string | null;
  usedBy: { id: string; name: string; tools: string[] | null }[];
}

export const authLabel = (auth: ToolServerLike["auth"]) => {
  switch (auth.type) {
    case "none":
      return "No credential";
    case "header":
      return auth.headerName
        ? `A credential in ${auth.headerName}`
        : "A credential in a header";
    case "task-token":
      return "The task's own token";
  }
};

export const credentialLabel: Record<CredentialState, string> = {
  "not-needed": "Not needed",
  set: "Set",
  missing: "Missing",
};

function credentialOf(server: ToolServerLike): CredentialState {
  if (server.auth.type !== "header") return "not-needed";
  return server.credential ? "set" : "missing";
}

export function toolServerRows(
  servers: ToolServerLike[],
  agents: AgentCapabilities[],
): ToolServerRow[] {
  return [...servers]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((server) => ({
      id: server.id,
      name: server.name,
      description: server.description,
      url: server.url,
      auth: authLabel(server.auth),
      credential: credentialOf(server),
      hint: server.credential?.hint ?? null,
      usedBy: agents.flatMap((agent) =>
        agent.version.tools
          .filter((tool) => tool.enabled && tool.name === server.name)
          .map((tool) => ({
            id: agent.id,
            name: agent.name,
            tools: tool.tools?.length ? tool.tools : null,
          })),
      ),
    }));
}

/** Tool servers agents' published versions name that the organization no longer has. */
export function missingToolServers(
  servers: { name: string }[],
  agents: AgentCapabilities[],
): { name: string; agents: { id: string; name: string }[] }[] {
  const known = new Set(servers.map((server) => server.name));
  const missing = new Map<string, { id: string; name: string }[]>();
  for (const agent of agents) {
    for (const tool of agent.version.tools) {
      if (!tool.enabled || known.has(tool.name)) continue;
      const list = missing.get(tool.name) ?? [];
      list.push({ id: agent.id, name: agent.name });
      missing.set(tool.name, list);
    }
  }
  return [...missing]
    .map(([name, list]) => ({ name, agents: list }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

interface SkillLike {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  latestVersion: number;
}

export interface SkillRow {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  latestVersion: number;
  /** Each agent pinning it, with the version it pins and whether that's behind the latest. */
  usedBy: { id: string; name: string; version: string; behind: boolean }[];
}

export function skillRows(
  skills: SkillLike[],
  agents: AgentCapabilities[],
): SkillRow[] {
  return [...skills]
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    )
    .map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      status: skill.status,
      latestVersion: skill.latestVersion,
      usedBy: agents.flatMap((agent) =>
        agent.version.skills
          .filter((pin) => pin.enabled && pin.name === skill.name)
          .map((pin) => ({
            id: agent.id,
            name: agent.name,
            version: pin.version,
            behind: Number(pin.version) < skill.latestVersion,
          })),
      ),
    }));
}

export interface CapabilityAttention {
  key: string;
  text: string;
}

/** What an owner or admin should look at, a sentence each. */
export function capabilityAttention(
  servers: ToolServerRow[],
  missing: ReturnType<typeof missingToolServers>,
  skills: SkillRow[],
): CapabilityAttention[] {
  const names = (list: { name: string }[]) =>
    list.map((item) => item.name).join(", ");
  return [
    ...servers
      .filter((server) => server.credential === "missing")
      .map((server) => ({
        key: `credential:${server.id}`,
        text:
          server.usedBy.length > 0
            ? `${server.name} needs a credential: its tools fail for ${names(server.usedBy)}.`
            : `${server.name} needs a credential before agents can use it.`,
      })),
    ...missing.map((server) => ({
      key: `missing:${server.name}`,
      text: `${names(server.agents)} ${server.agents.length === 1 ? "names" : "name"} a tool server ${server.name} that no longer exists.`,
    })),
    ...skills
      .filter((skill) => skill.status === "archived" && skill.usedBy.length > 0)
      .map((skill) => ({
        key: `archived:${skill.id}`,
        text: `${skill.name} is archived, but ${names(skill.usedBy)} still ${skill.usedBy.length === 1 ? "pins" : "pin"} it.`,
      })),
  ];
}

export function capabilityTotals(servers: ToolServerRow[], skills: SkillRow[]) {
  const active = skills.filter((skill) => skill.status === "active");
  return {
    toolServers: servers.length,
    skills: active.length,
    agentsWithTools: new Set(servers.flatMap((s) => s.usedBy.map((a) => a.id)))
      .size,
    behind: active.reduce(
      (n, skill) => n + skill.usedBy.filter((use) => use.behind).length,
      0,
    ),
  };
}
