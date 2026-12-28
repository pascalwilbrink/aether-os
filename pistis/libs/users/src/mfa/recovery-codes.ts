import { createHash, randomInt } from 'node:crypto';

/** How many recovery codes a person gets at a time. */
export const RECOVERY_CODE_COUNT = 10;

/** Base32 without the letters people misread (I, L, O, U) or 0 and 1. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/**
 * Ten single-use codes of 10 characters (about 49 bits each), shown once as
 * `XXXXX-XXXXX` (`../../../../docs/mfa.md`, Recovery codes). Random enough
 * that a plain SHA-256 is all they need: no slow hash.
 */
export function newRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const characters = Array.from(
      { length: 10 },
      () => ALPHABET[randomInt(ALPHABET.length)],
    ).join('');
    return `${characters.slice(0, 5)}-${characters.slice(5)}`;
  });
}

/** A code as typed: upper case, without spaces or dashes; null if it can't be one. */
export function normalizeRecoveryCode(code: string): string | null {
  const characters = code.replace(/[\s-]+/g, '').toUpperCase();
  return /^[A-Z0-9]{10}$/.test(characters) ? characters : null;
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256')
    .update(normalizeRecoveryCode(code) ?? code)
    .digest('hex');
}
