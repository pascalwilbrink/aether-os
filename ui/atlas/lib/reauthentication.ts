import type { FormState } from "./forms";

// As `lib/api/http.ts` names it (not imported here: it pulls in Next).
const REAUTHENTICATION_REQUIRED = "REAUTHENTICATION_REQUIRED";

/** The `max_age` of a fresh sign-in when the service didn't say (5 minutes). */
const DEFAULT_MAX_AGE = 300;

/**
 * A form's answer to a service asking for a fresh sign-in (`docs/mfa.md`,
 * Fresh sign-in; an `ApiError` with `REAUTHENTICATION_REQUIRED`): a message
 * and where to confirm it's them, coming back to `returnTo`, where they
 * submit again. Null for any other error.
 */
export function reauthenticationOf(
  error: unknown,
  returnTo: string,
): FormState | null {
  const problem = (error ?? {}) as { code?: unknown; maxAge?: unknown };
  if (problem.code !== REAUTHENTICATION_REQUIRED) {
    return null;
  }
  const maxAge =
    typeof problem.maxAge === "number" ? problem.maxAge : DEFAULT_MAX_AGE;
  const path =
    returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  return {
    error: `For this, confirm it's you: sign in again (your last sign-in is more than ${Math.round(maxAge / 60)} minutes old), then try once more.`,
    reauthenticate: `/auth/reauthenticate?returnTo=${encodeURIComponent(path)}&maxAge=${maxAge}`,
  };
}
