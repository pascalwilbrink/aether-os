import { type Descriptor, pistisClientOf } from '../descriptor.js';

/**
 * One of Pistis's clients as `faber generate` writes it into Pistis's
 * program (CLAUDE.md, Decisions: Pistis's clients, centrally), from a
 * descriptor's `pistisClient`: never a secret, only where it is.
 */
export interface PistisClientSpec {
  id: string;
  /**
   * `service`: client credentials, with a secret; `app`: public, code flow;
   * `native`: public, code flow to a loopback address on any port (Keramos).
   */
  kind: 'service' | 'app' | 'native';
  /** A service's platform permissions. */
  permissions?: string[];
  /** What a service may exchange tokens for (Hephaestus). */
  tokenExchange?: string[];
  /** Where a service's secret is in OpenBao. */
  secretPath?: string;
  /** An app's route: its redirect URIs are built from it. */
  route?: { host: string; path: string };
}

/** Where a client's secret is kept in OpenBao, by convention. */
export const clientSecretPath = (id: string): string =>
  `platform/pistis-clients/${id}`;

/**
 * The platform's OPA (CLAUDE.md, Decisions: one shared OPA): its own client,
 * pulling Themis's bundle with `platform:read`.
 */
export const OPA_CLIENT: PistisClientSpec = {
  id: 'opa',
  kind: 'service',
  permissions: ['platform:read'],
  secretPath: clientSecretPath('opa'),
};

/**
 * Keramos, the command line (../keramos/CLAUDE.md, Authentication): the same
 * public native client in every deployment, as Pistis has it locally.
 */
export const KERAMOS_CLIENT: PistisClientSpec = {
  id: 'keramos',
  kind: 'native',
};

/** The service whose bundle the platform's OPA pulls. */
export const POLICY_SERVICE = 'themis';

const TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';

/**
 * Every client Pistis serves in the deployment, by id: each descriptor's
 * `pistisClient` (a NestJS service's with its secret's path, an app's with
 * its route), the platform OPA's when Themis is described, and Keramos's.
 */
export function pistisClients(
  descriptors: readonly Descriptor[],
): PistisClientSpec[] {
  const clients: PistisClientSpec[] = [];
  for (const descriptor of descriptors) {
    const client = pistisClientOf(descriptor);
    if (!client) continue;
    if (descriptor.kind === 'next-app') {
      if (!descriptor.route) {
        throw new Error(
          `${descriptor.service} has a Pistis client but no route: its redirect URIs come from its route`,
        );
      }
      clients.push({
        id: client.id,
        kind: 'app',
        route: { host: descriptor.route.host, path: descriptor.route.path },
      });
    } else {
      clients.push({
        id: client.id,
        kind: 'service',
        permissions: client.permissions,
        ...(client.tokenExchange.length
          ? { tokenExchange: client.tokenExchange }
          : {}),
        secretPath:
          descriptor.secrets.PISTIS_CLIENT_SECRET ??
          clientSecretPath(client.id),
      });
    }
  }
  if (descriptors.some((d) => d.service === POLICY_SERVICE)) {
    clients.push(OPA_CLIENT);
  }
  clients.push(KERAMOS_CLIENT);
  const ids = clients.map((client) => client.id);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) {
    throw new Error(`Two descriptors share the Pistis client ${twice[0]}`);
  }
  return clients.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The key a service client's secret has in Pistis's secret object, and its
 * placeholder in `PISTIS_CLIENTS`'s template (`CLIENT_SECRET_POLIS`).
 */
export const clientSecretKey = (id: string): string =>
  `CLIENT_SECRET_${id.toUpperCase().replaceAll('-', '_')}`;

/** An app's address from its route, without a trailing `/`. */
export const appUrl = (
  scheme: string,
  domain: string,
  route: { host: string; path: string },
): string =>
  `${scheme}://${route.host}.${domain}${route.path === '/' ? '' : route.path.replace(/\/$/, '')}`;

/**
 * `PISTIS_CLIENTS` (Pistis's `zClient`, oidc-provider's client metadata)
 * as a template: each service's secret is a `{CLIENT_SECRET_<ID>}`
 * placeholder the target fills from OpenBao, so the value has to be safe
 * inside a JSON string (BOOTSTRAP.md: `openssl rand -hex 32`).
 */
export function pistisClientsTemplate(
  clients: readonly PistisClientSpec[],
  scheme: string,
  domain: string,
): string {
  return JSON.stringify(
    clients.map((client) => {
      if (client.kind === 'native') {
        return {
          client_id: client.id,
          application_type: 'native',
          redirect_uris: ['http://127.0.0.1/callback'],
          grant_types: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_method: 'none',
        };
      }
      if (client.kind === 'app') {
        if (!client.route) throw new Error(`${client.id} has no route`);
        const url = appUrl(scheme, domain, client.route);
        return {
          client_id: client.id,
          redirect_uris: [`${url}/auth/callback`],
          post_logout_redirect_uris: [`${url}/`],
          grant_types: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_method: 'none',
        };
      }
      const exchanges = client.tokenExchange ?? [];
      return {
        client_id: client.id,
        client_secret: `{${clientSecretKey(client.id)}}`,
        redirect_uris: [],
        response_types: [],
        grant_types: [
          'client_credentials',
          ...(exchanges.length ? [TOKEN_EXCHANGE_GRANT] : []),
        ],
        token_endpoint_auth_method: 'client_secret_basic',
        platform_permissions: client.permissions ?? ['platform:read'],
        ...(exchanges.length ? { token_exchange: exchanges } : {}),
      };
    }),
  );
}

/** Where each service client's secret is, by its key in Pistis's secret object. */
export function clientSecretPaths(
  clients: readonly PistisClientSpec[],
): Record<string, string> {
  return Object.fromEntries(
    clients.flatMap((client) =>
      client.kind === 'service' && client.secretPath
        ? [[clientSecretKey(client.id), client.secretPath]]
        : [],
    ),
  );
}
