/**
 * Where the services are, and how the agent's model is chosen. Every value
 * has the local default of `pnpm start:dev` (../CLAUDE.md, Local
 * development), so a plain `pnpm flow` runs against a laptop.
 */
export interface FlowConfig {
  pistis: string;
  polis: string;
  agora: string;
  pylon: string;
  hephaestus: string;
  kairos: string;
  ergon: string;
  archeion: string;
  initium: string;
  /** The `operator` development client, which creates the flow's user. */
  operatorClientId: string;
  operatorClientSecret: string;
  /** The public client the user signs in with (Iris's). */
  clientId: string;
  redirectUri: string;
  /** The agent's model; empty: the catalogue's first active chat model. */
  modelProvider: string;
  model: string;
  /** A provider key set as the organization's; without one none is set. */
  providerKey: string;
  /** How long to wait for the task to finish. */
  taskTimeoutMs: number;
}

type Env = Record<string, string | undefined>;

const url = (env: Env, name: string, fallback: string) =>
  (env[name] ?? fallback).replace(/\/+$/, '');

export function configFrom(env: Env): FlowConfig {
  const timeout = Number(env.E2E_TASK_TIMEOUT_MS ?? 5 * 60_000);
  if (!Number.isInteger(timeout) || timeout <= 0) {
    throw new Error('E2E_TASK_TIMEOUT_MS must be a positive whole number');
  }
  if (env.E2E_PROVIDER_KEY && !env.E2E_MODEL_PROVIDER) {
    throw new Error('E2E_PROVIDER_KEY needs E2E_MODEL_PROVIDER');
  }
  return {
    pistis: url(env, 'PISTIS_URL', 'http://localhost:3003'),
    polis: url(env, 'POLIS_URL', 'http://localhost:3001'),
    agora: url(env, 'AGORA_URL', 'http://localhost:3008'),
    pylon: url(env, 'PYLON_URL', 'http://localhost:3011'),
    hephaestus: url(env, 'HEPHAESTUS_URL', 'http://localhost:3002'),
    kairos: url(env, 'KAIROS_URL', 'http://localhost:3005'),
    ergon: url(env, 'ERGON_URL', 'http://localhost:3013'),
    archeion: url(env, 'ARCHEION_URL', 'http://localhost:3020'),
    initium: url(env, 'INITIUM_URL', 'http://localhost:3015'),
    operatorClientId: env.E2E_OPERATOR_CLIENT_ID ?? 'operator',
    operatorClientSecret:
      env.E2E_OPERATOR_CLIENT_SECRET ?? 'operator-dev-secret',
    clientId: env.E2E_CLIENT_ID ?? 'iris',
    redirectUri: env.E2E_REDIRECT_URI ?? 'http://localhost:3010/auth/callback',
    modelProvider: env.E2E_MODEL_PROVIDER ?? '',
    model: env.E2E_MODEL ?? '',
    providerKey: env.E2E_PROVIDER_KEY ?? '',
    taskTimeoutMs: timeout,
  };
}
