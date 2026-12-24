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
