import { Logger } from '@nestjs/common';
import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';

/** One push to one phone (../docs/push.md, The payload): IDs only. */
export interface PushMessage {
  /** The FCM registration token. */
  token: string;
  data: {
    v: '1';
    notificationId: string;
    type: string;
    organizationId: string;
    link: string;
  };
  priority: 'high' | 'normal';
  ttlSeconds: number;
  /** The notification's ID, so a retried send replaces itself. */
  collapseKey: string;
}

/**
 * What became of one push: sent; the token is dead (the subscription goes,
 * not a failure); try again later (FCM's `Retry-After` when it gave one);
 * or refused for a reason of ours (logged, never retried).
 */
export type PushResult =
  | { kind: 'sent' }
  | { kind: 'unregistered' }
  | { kind: 'retry'; reason: string; retryAfterMs?: number }
  | { kind: 'rejected'; reason: string };

/**
 * Sends one push (../docs/push.md, Sending). An interface like
 * `EmailSender`: FCM in production, the log locally, a fake in tests.
 */
export abstract class PushSender {
  abstract send(message: PushMessage): Promise<PushResult>;
}

/** A token shortened for the log: it identifies an installation. */
export const shortToken = (token: string): string =>
  token.length > 12 ? `${token.slice(0, 6)}…${token.slice(-4)}` : '…';

/** Writes each push to the log instead (`PUSH_DRIVER=log`). Counts as sent. */
export class LogPushSender extends PushSender {
  private readonly logger = new Logger('Push');

  send(message: PushMessage): Promise<PushResult> {
    this.logger.log(
      `Push (not sent, PUSH_DRIVER=log) to ${shortToken(message.token)}: ` +
        `${message.data.type} ${message.data.notificationId} ` +
        `(${message.priority}) ${message.data.link}`,
    );
    return Promise.resolve({ kind: 'sent' });
  }
}

/** `PUSH_DRIVER=none`: nothing is recorded pending, so nothing reaches here. */
export class NoPushSender extends PushSender {
  send(): Promise<PushResult> {
    return Promise.resolve({ kind: 'rejected', reason: 'push is turned off' });
  }
}

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

const zServiceAccount = z.object({
  project_id: z.string().min(1).optional(),
  client_email: z.string().min(1),
  private_key: z.string().min(1),
  token_uri: z.url().default('https://oauth2.googleapis.com/token'),
});

const zFcmError = z
  .object({
    error: z
      .object({
        status: z.string().optional(),
        message: z.string().optional(),
        details: z
          .array(
            z
              .object({
                errorCode: z.string().optional(),
                fieldViolations: z
                  .array(z.object({ field: z.string().optional() }).loose())
                  .optional(),
              })
              .loose(),
          )
          .optional(),
      })
      .loose(),
  })
  .loose();

export interface FcmOptions {
  /** The service account's JSON key (`FCM_SERVICE_ACCOUNT`). */
  serviceAccount: string;
  /** `FCM_PROJECT_ID`, else the key's `project_id`. */
  projectId?: string;
  /** FCM's origin; tests point it elsewhere. */
  endpoint?: string;
  fetch?: typeof fetch;
}

/**
 * Firebase Cloud Messaging's HTTP v1 API (`PUSH_DRIVER=fcm`): an OAuth
 * access token for the service account (a signed JWT exchanged at its
 * `token_uri`), cached until a minute before it expires, then
 * `POST /v1/projects/<project>/messages:send` per phone. Data messages
 * only: the app writes the visible notification from Kerykes's inbox.
 */
export class FcmPushSender extends PushSender {
  private readonly account: z.infer<typeof zServiceAccount>;
  private readonly projectId: string;
  private readonly endpoint: string;
  private readonly fetch: typeof fetch;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(options: FcmOptions) {
    super();
    let parsed: unknown;
    try {
      parsed = JSON.parse(options.serviceAccount);
    } catch {
      throw new Error('FCM_SERVICE_ACCOUNT is not JSON');
    }
    const account = zServiceAccount.safeParse(parsed);
    if (!account.success) {
      throw new Error(
        "FCM_SERVICE_ACCOUNT isn't a service account's key (client_email, private_key)",
      );
    }
    this.account = account.data;
    const projectId = options.projectId ?? account.data.project_id;
    if (!projectId) {
      throw new Error('FCM_PROJECT_ID is needed: the key names no project');
    }
    this.projectId = projectId;
    this.endpoint = options.endpoint ?? 'https://fcm.googleapis.com';
    this.fetch = options.fetch ?? fetch;
  }

  async send(message: PushMessage): Promise<PushResult> {
    let response: Response;
    try {
      response = await this.fetch(
        `${this.endpoint}/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${await this.accessToken()}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: message.token,
              data: message.data,
              android: {
                priority: message.priority,
                ttl: `${message.ttlSeconds}s`,
                collapse_key: message.collapseKey,
              },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch (error) {
      return { kind: 'retry', reason: `FCM unreachable: ${String(error)}` };
    }
    if (response.ok) {
      await response.body?.cancel();
      return { kind: 'sent' };
    }
    return this.failure(response);
  }

  /** Whether the service account gets a token, for `/health`. */
  async verify(): Promise<void> {
    await this.accessToken();
  }

  private async failure(response: Response): Promise<PushResult> {
    const body = zFcmError.safeParse(await response.json().catch(() => ({})));
    const error = body.success ? body.data.error : undefined;
    const codes = (error?.details ?? []).map((detail) => detail.errorCode);
    const reason =
      `FCM ${response.status} ${error?.status ?? ''} ${codes.join(',')}`.trim();
    if (
      codes.includes('UNREGISTERED') ||
      codes.includes('SENDER_ID_MISMATCH')
    ) {
      return { kind: 'unregistered' };
    }
    if (response.status === 400) {
      const aboutToken = (error?.details ?? []).some((detail) =>
        (detail.fieldViolations ?? []).some((v) => v.field === 'message.token'),
      );
      return aboutToken
        ? { kind: 'unregistered' }
        : { kind: 'rejected', reason: `${reason}: ${error?.message ?? ''}` };
    }
    if (response.status === 401) {
      this.token = null; // A fresh one next time.
      return { kind: 'retry', reason };
    }
    if (response.status === 429 || response.status >= 500) {
      const seconds = Number(response.headers.get('retry-after'));
      return {
        kind: 'retry',
        reason,
        ...(Number.isFinite(seconds) && seconds > 0
          ? { retryAfterMs: seconds * 1000 }
          : {}),
      };
    }
    return { kind: 'rejected', reason };
  }

  private async accessToken(now = Date.now()): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > now) {
      return this.token.value;
    }
    const key = await importPKCS8(this.account.private_key, 'RS256');
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.account.client_email)
      .setAudience(this.account.token_uri)
      .setIssuedAt(Math.floor(now / 1000))
      .setExpirationTime(Math.floor(now / 1000) + 3600)
      .sign(key);
    const response = await this.fetch(this.account.token_uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Google refused the FCM token (${response.status})`);
    }
    const token = z
      .object({ access_token: z.string(), expires_in: z.number() })
      .parse(await response.json());
    this.token = {
      value: token.access_token,
      expiresAt: now + token.expires_in * 1000,
    };
    return token.access_token;
  }
}
