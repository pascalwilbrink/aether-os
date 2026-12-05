import { readFile } from 'node:fs/promises';

/**
 * Where Kubernetes mounts a pod's service account token, which OpenBao's
 * Kubernetes auth logs in with.
 */
export const SERVICE_ACCOUNT_TOKEN_FILE =
  '/var/run/secrets/kubernetes.io/serviceaccount/token';

export interface LoadOwnSecretsOptions {
  /** The environment read and filled (default `process.env`). */
  env?: NodeJS.ProcessEnv;
  /** For tests. */
  fetch?: typeof fetch;
  /** The service account token's file (Kubernetes auth). */
  tokenFile?: string;
  /** Keep a token from Kubernetes auth alive while the service runs (default true). */
  renew?: boolean;
  timeoutMs?: number;
}

export interface LoadedSecrets {
  /** The variables filled from OpenBao (names only, never values). */
  filled: string[];
  /** Stops renewing the token (tests, shutdown). */
  stop(): void;
}

/**
 * A service's own configuration secrets from OpenBao, before its
 * configuration is validated (docs/engineering.md, Configuration and
 * secrets; faber/CLAUDE.md, Decisions: Secrets). Called in each service's
 * `main.ts`, before Nest boots.
 *
 * - `OPENBAO_SECRETS`: what to fill, `NAME=path,NAME=path` (paths in the KV
 *   version 2 engine at `OPENBAO_KV_MOUNT`, default `secret`, each value
 *   under `value`). Not set: nothing happens, as in local development. A
 *   variable already set keeps its value.
 * - `OPENBAO_TEMPLATES`: variables whose `{NAME}` placeholders are replaced
 *   by the secrets just loaded (Pistis's `PISTIS_CLIENTS`).
 * - Signing in: `OPENBAO_TOKEN`, or Kubernetes auth with `OPENBAO_ROLE`
 *   (the pod's service account token, at `auth/<OPENBAO_AUTH_MOUNT>`,
 *   default `kubernetes`). The token Kubernetes auth gives becomes
 *   `OPENBAO_TOKEN` too, so the service's `SecretStore` uses it, and is
 *   renewed at half its lease while the service runs.
 *
 * Fails (and the service doesn't start) when a secret can't be read, naming
 * the variable and path, never a value.
 */
export async function loadOwnSecrets(
  options: LoadOwnSecretsOptions = {},
): Promise<LoadedSecrets> {
  const env = options.env ?? process.env;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5000;
  const wanted = parseSecrets(env.OPENBAO_SECRETS);
  const loaded: LoadedSecrets = { filled: [], stop: () => undefined };
  if (!wanted.length && !env.OPENBAO_ROLE) return loaded;

  const address = env.OPENBAO_ADDR?.replace(/\/$/, '');
  if (!address) {
    throw new Error(
      'OPENBAO_SECRETS or OPENBAO_ROLE is set, but OPENBAO_ADDR is not',
    );
  }
  const call = async (
    method: string,
    path: string,
    token?: string,
    body?: unknown,
  ): Promise<Response> => {
    try {
      return await request(`${address}/v1/${path}`, {
        method,
        headers: {
          ...(token ? { 'x-vault-token': token } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new Error(
        `OpenBao could not be reached at ${address}: ${String(error)}`,
      );
    }
  };

  let token = env.OPENBAO_TOKEN;
  if (!token) {
    const role = env.OPENBAO_ROLE;
    if (!role) {
      throw new Error(
        'OPENBAO_SECRETS is set, but neither OPENBAO_TOKEN nor OPENBAO_ROLE',
      );
    }
    const mount = env.OPENBAO_AUTH_MOUNT || 'kubernetes';
    const jwt = (
      await readFile(options.tokenFile ?? SERVICE_ACCOUNT_TOKEN_FILE, 'utf8')
    ).trim();
    const response = await call('POST', `auth/${mount}/login`, undefined, {
      role,
      jwt,
    });
    if (!response.ok) {
      throw new Error(
        `OpenBao refused the Kubernetes login as ${role} (${response.status})`,
      );
    }
    const auth = (
      (await response.json()) as {
        auth?: {
          client_token?: string;
          lease_duration?: number;
          renewable?: boolean;
        };
      }
    ).auth;
    if (!auth?.client_token) {
      throw new Error(`OpenBao gave no token for ${role}`);
    }
    token = auth.client_token;
    env.OPENBAO_TOKEN = token;
    if (options.renew !== false && auth.renewable && auth.lease_duration) {
      loaded.stop = keepRenewed(call, token, auth.lease_duration);
    }
  }

  const mount = env.OPENBAO_KV_MOUNT || 'secret';
  const values = new Map<string, string>();
  for (const { name, path } of wanted) {
    const response = await call(
      'GET',
      `${mount}/data/${path.split('/').map(encodeURIComponent).join('/')}`,
      token,
    );
    if (!response.ok) {
      loaded.stop();
      throw new Error(
        `${name}: OpenBao answered ${response.status} reading ${path}`,
      );
    }
    const value = (
      (await response.json()) as {
        data?: { data?: { value?: unknown } };
      }
    ).data?.data?.value;
    if (typeof value !== 'string') {
      loaded.stop();
      throw new Error(`${name}: ${path} in OpenBao has no "value"`);
    }
    values.set(name, value);
    if (env[name] === undefined) {
      env[name] = value;
      loaded.filled.push(name);
    }
  }

  for (const name of list(env.OPENBAO_TEMPLATES)) {
    const template = env[name];
    if (template === undefined) continue;
    env[name] = template.replace(
      /\{([A-Z][A-Z0-9_]*)\}/g,
      (match, key: string) => values.get(key) ?? match,
    );
  }
  return loaded;
}

/** `NAME=path,NAME=path`, in order. */
export function parseSecrets(
  value: string | undefined,
): { name: string; path: string }[] {
  return list(value).map((entry) => {
    const at = entry.indexOf('=');
    const name = entry.slice(0, at).trim();
    const path = entry.slice(at + 1).trim();
    if (at < 1 || !/^[A-Z][A-Z0-9_]*$/.test(name) || !path) {
      throw new Error(
        `OPENBAO_SECRETS: "${entry}" isn't NAME=path (e.g. PISTIS_CLIENT_SECRET=platform/pistis-clients/polis)`,
      );
    }
    return { name, path };
  });
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Renews the token at half its lease; a failure is retried at the next turn. */
function keepRenewed(
  call: (method: string, path: string, token?: string) => Promise<Response>,
  token: string,
  leaseSeconds: number,
): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const schedule = (seconds: number) => {
    if (stopped) return;
    timer = setTimeout(() => void renew(), Math.max(seconds / 2, 5) * 1000);
    timer.unref();
  };
  const renew = async () => {
    try {
      const response = await call('POST', 'auth/token/renew-self', token);
      if (!response.ok) throw new Error(`OpenBao answered ${response.status}`);
      const auth = (
        (await response.json()) as {
          auth?: { lease_duration?: number };
        }
      ).auth;
      schedule(auth?.lease_duration ?? leaseSeconds);
    } catch (error) {
      process.emitWarning(
        `Renewing the OpenBao token failed: ${String(error)}`,
        'OpenBaoWarning',
      );
      schedule(leaseSeconds);
    }
  };
  schedule(leaseSeconds);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
