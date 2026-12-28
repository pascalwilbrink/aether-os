import { createHmac, randomBytes } from 'node:crypto';

/**
 * Authenticator apps' one-time codes: TOTP (RFC 6238) on HOTP (RFC 4226),
 * with the parameters every app supports (SHA-1, 6 digits, 30-second
 * steps), from `node:crypto` (`../../../../docs/mfa.md`, Factors).
 */
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps accepted on each side of the current one (clocks drift). */
export const TOTP_DRIFT_STEPS = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** A new 160-bit secret (RFC 4226 recommends at least 128). */
export function newTotpSecret(): Buffer {
  return randomBytes(20);
}

/** RFC 4648 base32 without padding: how apps and `otpauth://` take secrets. */
export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32[(value << (5 - bits)) & 31];
  }
  return output;
}

/** The step a time falls in. */
export function totpStep(now: number): number {
  return Math.floor(now / 1000 / TOTP_STEP_SECONDS);
}

/** HOTP's code for `counter` (RFC 4226, 5.3: dynamic truncation). */
export function hotp(
  secret: Buffer,
  counter: number,
  digits = TOTP_DIGITS,
  algorithm: 'sha1' | 'sha256' | 'sha512' = 'sha1',
): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac(algorithm, secret).update(message).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/** A code as typed: digits only, spaces dropped; null if it isn't one. */
export function normalizeTotpCode(code: string): string | null {
  const digits = code.replace(/\s+/g, '');
  return new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(digits) ? digits : null;
}

/**
 * The step `code` is valid for, within the drift around `now` and after
 * `lastStep` (a code is never accepted twice, nor one older than the last
 * one used); null when it isn't.
 */
export function matchTotp(
  secret: Buffer,
  code: string,
  now: number,
  lastStep: number | null,
): number | null {
  const current = totpStep(now);
  for (
    let step = current - TOTP_DRIFT_STEPS;
    step <= current + TOTP_DRIFT_STEPS;
    step += 1
  ) {
    if (lastStep !== null && step <= lastStep) continue;
    if (constantTimeEqual(hotp(secret, step), code)) return step;
  }
  return null;
}

/** What an app scans: `otpauth://totp/Aether-os:<account>?…`. */
export function otpauthUri(secret: Buffer, account: string): string {
  const issuer = 'Aether-os';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret: base32Encode(secret),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}
