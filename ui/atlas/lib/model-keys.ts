import { PROVIDERS } from "./models";

/**
 * The organization's provider keys (Pylon, docs/models.md, Keys): write
 * only, so a form takes a key and Pylon keeps it in OpenBao, returning only
 * its last characters.
 */
export type Provider = (typeof PROVIDERS)[number];

export const isProvider = (value: unknown): value is Provider =>
  PROVIDERS.some((provider) => provider === value);

/** Providers that are a server the organization runs: a base URL and an optional key. */
export const isSelfHosted = (provider: string) => provider === "ollama";

/**
 * A key's request from its form, or what's wrong: an API key for the
 * hosted providers; for Ollama its server's base URL and maybe a key.
 */
export function keyFromForm(
  provider: string,
  fields: { apiKey?: string; baseUrl?: string },
): { body: { apiKey?: string; baseUrl?: string } } | { error: string } {
  const apiKey = (fields.apiKey ?? "").trim();
  if (!isSelfHosted(provider)) {
    return apiKey.length < 8
      ? { error: "Paste the whole API key." }
      : { body: { apiKey } };
  }
  const baseUrl = (fields.baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/./.test(baseUrl)) {
    return {
      error:
        "The server's URL starts with https:// (e.g. https://ollama.example.com).",
    };
  }
  if (apiKey && apiKey.length < 8) {
    return { error: "Paste the whole API key, or leave it empty." };
  }
  return { body: apiKey ? { baseUrl, apiKey } : { baseUrl } };
}
