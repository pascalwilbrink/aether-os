/**
 * What Pistis emails a person when their second factors change
 * (`../../../../docs/mfa.md`, Managing factors): what happened, when, and
 * what to do if it wasn't them. Never a code or a secret.
 */
export type MfaNotice =
  | { kind: 'factor-added'; name: string }
  | { kind: 'factor-removed'; name: string; mfaOff: boolean }
  | { kind: 'recovery-codes-made' }
  | { kind: 'recovery-code-used'; left: number }
  | { kind: 'factors-reset' };

const IF_NOT_YOU =
  "If it wasn't you, reset your password from the sign-in page at once, and ask your platform's operator for help.";

export function mfaNoticeEmail(
  notice: MfaNotice,
  options: { displayName: string; at: Date; securityUrl: string },
): { subject: string; text: string } {
  const when = `${options.at.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  const [subject, what] = describe(notice);
  return {
    subject,
    text: [
      `Hello ${options.displayName},`,
      '',
      `${what} (${when}).`,
      '',
      `Your sign-in's security settings: ${options.securityUrl}`,
      '',
      notice.kind === 'factors-reset'
        ? "If you didn't ask for this, tell your platform's operator at once."
        : IF_NOT_YOU,
    ].join('\n'),
  };
}

function describe(notice: MfaNotice): [string, string] {
  switch (notice.kind) {
    case 'factor-added':
      return [
        'A second factor was added to your Aether-os account',
        `The authenticator app "${notice.name}" was added to your account; signing in now asks for a code from it after your password`,
      ];
    case 'factor-removed':
      return [
        'A second factor was removed from your Aether-os account',
        notice.mfaOff
          ? `The authenticator app "${notice.name}" was removed from your account. It was the last one: signing in asks for your password only now`
          : `The authenticator app "${notice.name}" was removed from your account`,
      ];
    case 'recovery-codes-made':
      return [
        'New recovery codes for your Aether-os account',
        'New recovery codes were made for your account; the earlier ones no longer work',
      ];
    case 'recovery-code-used':
      return [
        'A recovery code was used to sign in to your Aether-os account',
        `A recovery code was used to sign in to your account. You have ${notice.left} left${notice.left <= 3 ? ': make new ones on your security page' : ''}`,
      ];
    case 'factors-reset':
      return [
        "Your Aether-os account's second factors were removed",
        "Your platform's operator removed your second factors and recovery codes, as asked: signing in asks for your password only until you add one again",
      ];
  }
}
