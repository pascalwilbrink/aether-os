import type { ApiKey } from "./api/pistis";

/**
 * A service account's API keys (Pistis): how long a new one lasts, and what
 * the list says about each. Revoked keys are deleted by Pistis, so the list
 * holds the working and the expired ones.
 */

export const KEY_EXPIRY_CHOICES = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "never", label: "Never" },
] as const;

export const DEFAULT_KEY_EXPIRY = "90";

const DAY = 24 * 60 * 60 * 1000;

/** A new key's request from the form, or what's wrong with it. */
export function apiKeyRequestFrom(
  name: string,
  expiry: string,
  now: Date,
): { name: string; expiresAt: string | null } | { error: string } {
  if (!name) return { error: "Say what the key is for." };
  if (name.length > 200)
    return { error: "Keep the name under 200 characters." };
  if (expiry === "never") return { name, expiresAt: null };
  const choice = KEY_EXPIRY_CHOICES.find((entry) => entry.value === expiry);
  if (!choice) return { error: "Choose when the key expires." };
  return {
    name,
    expiresAt: new Date(
      now.getTime() + Number(choice.value) * DAY,
    ).toISOString(),
  };
}

/** The most agents one key may name (Pistis's limit). */
export const MAX_KEY_AGENTS = 50;

/**
 * What a new key's tokens are limited to (docs/agent-calls.md): one
 * project, or the organization ("" in the form); and the agents they may
 * call, or any (none checked).
 */
export function apiKeyScopeFrom(
  projectId: string,
  agentIds: string[],
): { projectId: string | null; agentIds: string[] | null } | { error: string } {
  const agents = [...new Set(agentIds.filter(Boolean))];
  if (agents.length > MAX_KEY_AGENTS) {
    return { error: `Choose at most ${MAX_KEY_AGENTS} agents.` };
  }
  return {
    projectId: projectId || null,
    agentIds: agents.length > 0 ? agents : null,
  };
}

/** What a key reaches, in words: its project and agents, by name. */
export function apiKeyScopeLabel(
  key: Pick<ApiKey, "projectId" | "agentIds">,
  projectName: (id: string) => string | undefined,
  agentName: (id: string) => string | undefined,
): string {
  const where = key.projectId
    ? `project ${projectName(key.projectId) ?? "(deleted)"}`
    : "the whole organization";
  if (!key.agentIds) return `Reaches ${where}`;
  const names = key.agentIds.map((id) => agentName(id) ?? "an archived agent");
  return `Reaches ${where}; calls only ${names.join(", ")}`;
}

export const isExpired = (key: Pick<ApiKey, "expiresAt">, now: Date) =>
  key.expiresAt !== null && new Date(key.expiresAt).getTime() <= now.getTime();

/** Working keys first, newest first; then the expired ones. */
export function sortedKeys(keys: ApiKey[], now: Date): ApiKey[] {
  return [...keys].sort(
    (a, b) =>
      Number(isExpired(a, now)) - Number(isExpired(b, now)) ||
      b.createdAt.localeCompare(a.createdAt),
  );
}
