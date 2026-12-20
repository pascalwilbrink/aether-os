import {
  request as httpRequest,
  type IncomingHttpHeaders,
  type RequestOptions,
} from 'node:http';
import { request as httpsRequest } from 'node:https';

/**
 * Where Docker Sandboxes' API is (`SANDBOX_DRIVER=docker-sandboxes`): Docker
 * Cloud Sandboxes (`https://public-api.docker.com`, a bearer token from a
 * personal access token) or the local `sbx` daemon (its socket, no token).
 */
export interface DockerSandboxesConnection {
  /** The API's origin; with `socketPath`, only its path is used. */
  baseUrl: string;
  /** The local daemon's socket (`sbx daemon status --json`). */
  socketPath?: string;
  /** For Cloud: exchanged for a short-lived bearer token at `tokenUrl`. */
  credentials?: { username: string; accessToken: string };
  /** Docker Hub's token endpoint. */
  tokenUrl?: string;
  /** Per request (default 60 s). */
  timeoutMs?: number;
}

export interface ApiRequest {
  query?: Record<string, string | undefined>;
  json?: unknown;
  body?: Buffer;
  contentType?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ApiResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** An answer of Docker Sandboxes' API other than 2xx, with its error code. */
export class DockerSandboxesError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'DockerSandboxesError';
  }
}

interface Operation {
  id: string;
  status: 'running' | 'succeeded' | 'failed';
  failure?: { message?: string; reason?: string };
}

const DEFAULT_TOKEN_URL = 'https://hub.docker.com/v2/auth/token';

/**
 * A small client for Docker Sandboxes' HTTP API (`/v0`, experimental: see
 * its OpenAPI document, `GET /v0/openapi`). Only what the driver uses; no
 * SDK, there being none for Node yet.
 */
export class DockerSandboxesClient {
  private token?: { value: string; expiresAt: number };

  constructor(private readonly connection: DockerSandboxesConnection) {}

  async send(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: ApiRequest = {},
  ): Promise<ApiResponse> {
    let response = await this.attempt(method, path, options);
    if (response.status === 401 && this.connection.credentials) {
      // The bearer token expired early: exchange the access token again.
      this.token = undefined;
      response = await this.attempt(method, path, options);
    }
    if (response.status >= 400) {
      throw errorOf(method, path, response);
    }
    return response;
  }

  async json<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: ApiRequest = {},
  ): Promise<{ status: number; headers: IncomingHttpHeaders; body: T }> {
    const response = await this.send(method, path, options);
    const text = response.body.toString('utf8');
    return {
      status: response.status,
      headers: response.headers,
      body: (text ? JSON.parse(text) : undefined) as T,
    };
  }

  /**
   * Waits for a long-running change (`202` and its `Location`) to finish;
   * a failed operation throws.
   */
  async waitFor(
    location: string,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (let delay = 250; ; delay = Math.min(delay * 2, 2_000)) {
      signal.throwIfAborted();
      const { body } = await this.json<Operation>('GET', location, { signal });
      if (body.status === 'succeeded') return;
      if (body.status === 'failed') {
        throw new DockerSandboxesError(
          409,
          'failed_precondition',
          `Docker Sandboxes' operation ${body.id} failed: ${body.failure?.message ?? 'no reason given'}`,
          body.failure?.reason,
        );
      }
      if (Date.now() > deadline) {
        throw new Error(
          `Docker Sandboxes' operation ${body.id} took longer than ${timeoutMs} ms`,
        );
      }
      await sleep(delay, signal);
    }
  }

  private async attempt(
    method: string,
    path: string,
    options: ApiRequest,
  ): Promise<ApiResponse> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...options.headers,
    };
    let body: Buffer | undefined = options.body;
    if (options.json !== undefined) {
      body = Buffer.from(JSON.stringify(options.json));
      headers['content-type'] = 'application/json';
    } else if (body) {
      headers['content-type'] =
        options.contentType ?? 'application/octet-stream';
    }
    const bearer = await this.bearer(options.signal);
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    const url = new URL(path, this.connection.baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    return send(url, method, headers, body, {
      socketPath: this.connection.socketPath,
      timeoutMs: options.timeoutMs ?? this.connection.timeoutMs ?? 60_000,
      signal: options.signal,
    });
  }

  /** A bearer token for Cloud, renewed a minute before it expires. */
  private async bearer(signal?: AbortSignal): Promise<string | undefined> {
    const { credentials } = this.connection;
    if (!credentials) return undefined;
    if (this.token && this.token.expiresAt - 60_000 > Date.now()) {
      return this.token.value;
    }
    const url = new URL(this.connection.tokenUrl ?? DEFAULT_TOKEN_URL);
    const response = await send(
      url,
      'POST',
      { 'content-type': 'application/json', accept: 'application/json' },
      Buffer.from(
        JSON.stringify({
          identifier: credentials.username,
          secret: credentials.accessToken,
        }),
      ),
      { timeoutMs: this.connection.timeoutMs ?? 60_000, signal },
    );
    if (response.status >= 400) {
      throw new DockerSandboxesError(
        response.status,
        'unauthenticated',
        `Docker refused the access token (${response.status})`,
      );
    }
    const { access_token: value } = JSON.parse(
      response.body.toString('utf8'),
    ) as { access_token?: string };
    if (!value) {
      throw new DockerSandboxesError(
        502,
        'unauthenticated',
        'Docker answered without a bearer token',
      );
    }
    this.token = { value, expiresAt: expiryOf(value) };
    return value;
  }
}

function send(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
  options: { socketPath?: string; timeoutMs: number; signal?: AbortSignal },
): Promise<ApiResponse> {
  return new Promise((resolve, reject) => {
    const target: RequestOptions = options.socketPath
      ? {
          socketPath: options.socketPath,
          path: `${url.pathname}${url.search}`,
          method,
          headers: { ...headers, host: 'localhost' },
        }
      : {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          method,
          headers,
        };
    const request = (
      !options.socketPath && url.protocol === 'https:'
        ? httpsRequest
        : httpRequest
    )(target, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }),
      );
      response.on('error', reject);
    });
    const timer = setTimeout(
      () =>
        request.destroy(
          new Error(
            `Docker Sandboxes didn't answer ${method} ${url.pathname} within ${options.timeoutMs} ms`,
          ),
        ),
      options.timeoutMs,
    );
    const onAbort = () => request.destroy(options.signal?.reason as Error);
    options.signal?.addEventListener('abort', onAbort, { once: true });
    request.on('close', () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    });
    request.on('error', reject);
    request.end(body);
  });
}

function errorOf(
  method: string,
  path: string,
  response: ApiResponse,
): DockerSandboxesError {
  let code: string | undefined;
  let message = `Docker Sandboxes answered ${response.status} to ${method} ${path.split('?')[0]}`;
  let reason: string | undefined;
  try {
    const { error } = JSON.parse(response.body.toString('utf8')) as {
      error?: {
        code?: string;
        message?: string;
        details?: { reason?: string };
      };
    };
    code = error?.code;
    reason = error?.details?.reason;
    if (error?.message) message = `${message}: ${error.message}`;
  } catch {
    // Not the API's error body.
  }
  return new DockerSandboxesError(response.status, code, message, reason);
}

/** A JWT's `exp`, else five minutes from now. */
function expiryOf(token: string): number {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { exp?: number };
    if (typeof payload.exp === 'number') return payload.exp * 1000;
  } catch {
    // Opaque.
  }
  return Date.now() + 5 * 60_000;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}
