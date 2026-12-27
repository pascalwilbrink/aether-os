import type { RequireMfa } from "./api/polis";

/** The choices of `requireMfa`, in order, as the Settings page shows them. */
export const REQUIRE_MFA_CHOICES: readonly {
  value: RequireMfa;
  label: string;
  text: string;
}[] = [
  {
    value: "none",
    label: "Nobody",
    text: "Two-step sign-in is up to each person: anyone can add an authenticator app or a passkey on Pistis's Security page.",
  },
  {
    value: "admins",
    label: "Owners and admins",
    text: "Owners and admins give a second step (an authenticator app's code, a passkey or a security key) whenever they sign in to the organization. Those without one set one up when they next sign in; their sessions are asked again within ten minutes.",
  },
  {
    value: "everyone",
    label: "Everyone",
    text: "Every member gives a second step (an authenticator app's code, a passkey or a security key) whenever they sign in to the organization. Those without one set one up when they next sign in; their sessions are asked again within ten minutes.",
  },
];

/** The choice for a value (unknown ones as `none`). */
export function requireMfaChoice(value: RequireMfa | undefined) {
  return (
    REQUIRE_MFA_CHOICES.find((choice) => choice.value === value) ??
    REQUIRE_MFA_CHOICES[0]
  );
}
