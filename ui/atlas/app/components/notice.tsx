import { Notice as SharedNotice } from "@aether-os/harmonia";

const MESSAGES: Record<string, string> = {
  "not-admin":
    "Atlas is for an organization's owners and admins, and you aren't one there.",
};

/** A message for an `?error=` code from the sign-in flow (or a message itself). */
export function Notice({ error }: { error: string | undefined }) {
  const messages = error?.includes(" ")
    ? { ...MESSAGES, [error]: error }
    : MESSAGES;
  return <SharedNotice error={error} messages={messages} />;
}
