import "server-only";

import { config } from "../config";

export interface ServiceHealth {
  name: string;
  /** What Atlas uses it for. */
  role: string;
  up: boolean;
  /** How long it took to answer, in milliseconds; null when it didn't. */
  latencyMs: number | null;
}

const SERVICES = () => [
  { name: "Pistis", role: "Sign-in and users", url: config.pistisUrl },
  {
    name: "Polis",
    role: "Organization, people and projects",
    url: config.polisUrl,
  },
  { name: "Agora", role: "Agents and councils", url: config.agoraUrl },
];

/**
 * Whether each service Atlas calls runs: its `/health/live` (no token)
 * answers within 1.5 s. Reachability only; its `/health` has its
 * dependencies.
 */
export async function serviceHealth(): Promise<ServiceHealth[]> {
  return Promise.all(
    SERVICES().map(async ({ name, role, url }) => {
      const started = performance.now();
      try {
        const response = await fetch(new URL("/health/live", url), {
          cache: "no-store",
          signal: AbortSignal.timeout(1500),
        });
        return {
          name,
          role,
          up: response.ok,
          latencyMs: Math.round(performance.now() - started),
        };
      } catch {
        return { name, role, up: false, latencyMs: null };
      }
    }),
  );
}
