import { RunnerFailure } from './runner.errors.js';

/** A started run of a routine. */
export interface StartedRoutine {
  sessionId: string;
  sessionUrl: string;
}

/** Anthropic asked to wait (`429`): try again after this long. */
export class RoutineRateLimitedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Anthropic limits the routine's starts: again in ${retryAfterMs} ms`);
    this.name = 'RoutineRateLimitedError';
  }
}

/**
 * Anthropic's API that starts Claude Code routines (../docs/routines.md):
 * `POST /v1/claude_code/routines/{routineId}/fire` with the routine's own
 * token. It has no idempotency key, so a start whose answer was lost can't
 * be tried again safely. Throws `RoutineRateLimitedError` for a `429` and
 * `RunnerFailure` otherwise.
 */
export abstract class RoutineApi {
  abstract fire(
    routineId: string,
    token: string,
    text: string,
  ): Promise<StartedRoutine>;
}

export class HttpRoutineApi extends RoutineApi {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 30_000,
  ) {
    super();
  }

  async fire(
    routineId: string,
    token: string,
    text: string,
  ): Promise<StartedRoutine> {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`;
    const url = new URL(
      `v1/claude_code/routines/${encodeURIComponent(routineId)}/fire`,
      base,
    );
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
          'user-agent': 'aether-os-hephaestus',
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // Sent or not, nobody knows: starting it again could run it twice.
      throw new RunnerFailure(
        `Starting the routine got no answer (${error instanceof Error ? error.message : String(error)}); it may be running: see claude.ai/code`,
        'infrastructure',
        false,
      );
    }
    const body = (await response.json().catch(() => null)) as {
      claude_code_session_id?: unknown;
      claude_code_session_url?: unknown;
      error?: { message?: unknown };
    } | null;
    if (response.ok) {
      const { claude_code_session_id: id, claude_code_session_url: link } =
        body ?? {};
      if (typeof id !== 'string' || typeof link !== 'string') {
        throw new RunnerFailure(
          'Anthropic started the routine without saying which session it is',
          'infrastructure',
          false,
        );
      }
      return { sessionId: id, sessionUrl: link };
    }
    const message =
      typeof body?.error?.message === 'string' ? `: ${body.error.message}` : '';
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      throw new RoutineRateLimitedError(
        Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new RunnerFailure(
        `Anthropic refused the routine's token (${response.status}${message}): its owner sets a new one in Iris`,
        'access_denied',
      );
    }
    if (response.status >= 500) {
      throw new RunnerFailure(
        `Anthropic failed to start the routine (${response.status}${message})`,
        'infrastructure',
      );
    }
    // 400 (paused, text too long), 404 (no such routine): its owner fixes it.
    throw new RunnerFailure(
      `Anthropic refused to start the routine (${response.status}${message})`,
      'infrastructure',
      false,
    );
  }
}
