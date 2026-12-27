import "server-only";

import { redirect } from "next/navigation";

import { tokenFingerprint } from "@aether-os/sign-in";
import { config } from "../config";

/**
 * A problem details error (RFC 9457) from an Aether-os API, with its
 * `code`, so pages can tell "not found" from "forbidden" from a business
 * rule.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    detail: string,
    /** The problem's `problems` (a field and what's wrong with it), when it lists any. */
    readonly problems: { path: string; message: string }[] = [],
    /** A fresh sign-in's `maxAge` (`REAUTHENTICATION_REQUIRED`), in seconds. */
    readonly maxAge?: number,
  ) {
    super(detail);
  }
}

/** A service's answer asking for a fresh sign-in first (`docs/mfa.md`). */
export const REAUTHENTICATION_REQUIRED = "REAUTHENTICATION_REQUIRED";

/** The problem code of a service that can't be reached or answers 502–504. */
export const SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE";

const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

/**
 * A JSON call to an Aether-os API with the session's access token. A
 * service that doesn't answer (refused, timed out) or answers 502–504 is an
 * `ApiError` with status 503 and `SERVICE_UNAVAILABLE`. A `401` (the token
 * is invalid or expired) signs out of Atlas (`/auth/expired`). With an
 * `if-match` header (the version a change is based on) it's refused
 * (`VERSION_MISMATCH`) when there's a newer one.
 */
export async function call<T>(
  base: string,
  path: string,
  token: string,
  init: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(new URL(path, base), {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(init.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.warn(`No answer from ${new URL(path, base).origin}`, error);
    throw new ApiError(
      503,
      SERVICE_UNAVAILABLE,
      `${serviceName(base)} can't be reached right now. It may still be starting: try again in a moment.`,
    );
  }
  if (response.status === 401) {
    // A fresh sign-in asked for is the form's to answer ("Confirm it's
    // you"); any other 401 is a token the service refused.
    const problem = (await response.json().catch(() => ({}))) as {
      code?: string;
      detail?: string;
      maxAge?: unknown;
    };
    if (problem.code === REAUTHENTICATION_REQUIRED) {
      throw new ApiError(
        401,
        REAUTHENTICATION_REQUIRED,
        problem.detail ?? "Sign in again to do this",
        [],
        typeof problem.maxAge === "number" ? problem.maxAge : undefined,
      );
    }
    redirect(`/auth/expired?token=${tokenFingerprint(token)}`);
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as {
      code?: string;
      detail?: string;
      problems?: unknown;
    };
    throw new ApiError(
      UNAVAILABLE_STATUSES.has(response.status) ? 503 : response.status,
      problem.code ??
        (UNAVAILABLE_STATUSES.has(response.status)
          ? SERVICE_UNAVAILABLE
          : undefined),
      problem.detail ?? `${response.status} ${response.statusText}`,
      problemsOf(problem.problems),
    );
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}

/** A problem's `problems`, those shaped as `{ path, message }`. */
function problemsOf(value: unknown): { path: string; message: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const { path, message } = (item ?? {}) as {
      path?: unknown;
      message?: unknown;
    };
    return typeof path === "string" && typeof message === "string"
      ? [{ path, message }]
      : [];
  });
}

/** Which service a base URL is, for messages. */
function serviceName(base: string): string {
  if (base === config.polisUrl) return "Polis";
  if (base === config.pistisUrl) return "Pistis";
  if (base === config.agoraUrl) return "Agora";
  if (base === config.ergonUrl) return "Ergon";
  if (base === config.seshatUrl) return "Seshat";
  if (base === config.epistemeUrl) return "Episteme";
  if (base === config.pylonUrl) return "Pylon";
  if (base === config.hephaestusUrl) return "Hephaestus";
  if (base === config.initiumUrl) return "Initium";
  if (base === config.archeionUrl) return "Archeion";
  if (base === config.proxenosUrl) return "Proxenos";
  if (base === config.themisUrl) return "Themis";
  if (base === config.kriterionUrl) return "Kriterion";
  if (base === config.mnemonUrl) return "Mnemon";
  if (base === config.kairosUrl) return "Kairos";
  return "A service";
}

/** A page of a cursor-paginated list. */
export type Page<T> = { items: T[]; nextCursor: string | null };

/**
 * Every item of a cursor-paginated list (an organization's departments,
 * teams or persons: hundreds at most), page by page.
 */
export async function all<T>(
  fetchPage: (cursor: string | null) => Promise<Page<T>>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<T> = await fetchPage(cursor);
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}
