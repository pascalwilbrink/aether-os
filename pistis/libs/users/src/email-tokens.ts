import { createHash, randomBytes } from 'node:crypto';

/** A new emailed link's token: 256 random bits, base64url (43 characters). */
export function newEmailToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What's stored and looked up: the token's SHA-256, hex. */
export function hashEmailToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Whether `text` looks like one of our tokens (checked before any lookup). */
export function isEmailToken(text: unknown): text is string {
  return typeof text === 'string' && /^[A-Za-z0-9_-]{43}$/.test(text);
}

/** Addresses compare trimmed and lowercase. */
export function sameAddress(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = a?.trim().toLowerCase();
  return Boolean(left) && left === b?.trim().toLowerCase();
}

/** The emails' text: plain, with the link on a line of its own. */
export function verificationEmail(options: {
  displayName: string;
  link: string;
  hours: number;
}): { subject: string; text: string } {
  return {
    subject: 'Verify your email address for Aether-os',
    text: [
      `Hello ${options.displayName},`,
      '',
      'Open this link to verify that this is your email address:',
      '',
      options.link,
      '',
      `The link works once, for ${plural(options.hours, 'hour')}. Invitations to organizations sent to this address are granted once it's verified.`,
      '',
      "If you didn't ask for this, you can ignore this email.",
    ].join('\n'),
  };
}

export function passwordResetEmail(options: {
  displayName: string;
  link: string;
  minutes: number;
}): { subject: string; text: string } {
  return {
    subject: 'Reset your Aether-os password',
    text: [
      `Hello ${options.displayName},`,
      '',
      'Someone asked to reset the password of your Aether-os account. Open this link to choose a new one:',
      '',
      options.link,
      '',
      `The link works once, for ${plural(options.minutes, 'minute')}.`,
      '',
      "If it wasn't you, ignore this email: your password stays as it is.",
    ].join('\n'),
  };
}

const plural = (count: number, unit: string) =>
  `${count} ${unit}${count === 1 ? '' : 's'}`;
