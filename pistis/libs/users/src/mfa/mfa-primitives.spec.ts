import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  hashRecoveryCode,
  newRecoveryCodes,
  normalizeRecoveryCode,
} from './recovery-codes.js';
import { keyId, SecretBox } from './secret-box.js';

describe('SecretBox', () => {
  it('opens what it sealed, with the same context only', () => {
    const box = new SecretBox([randomBytes(32)]);
    const secret = randomBytes(20);
    const sealed = box.seal(secret, 'factor-1');
    expect(box.open(sealed, 'factor-1').equals(secret)).toBe(true);
    expect(() => box.open(sealed, 'factor-2')).toThrow();
  });

  it('seals with the first key and opens with any', () => {
    const [old, current] = [randomBytes(32), randomBytes(32)];
    const sealed = new SecretBox([old]).seal(Buffer.from('s'), 'f');
    const rotated = new SecretBox([current, old]);
    expect(rotated.open(sealed, 'f').toString()).toBe('s');
    expect(rotated.seal(Buffer.from('s'), 'f').keyId).toBe(keyId(current));
    expect(() => new SecretBox([current]).open(sealed, 'f')).toThrow(
      /isn't configured/,
    );
  });
});

describe('recovery codes', () => {
  it('makes ten distinct codes', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });

  it('reads codes however they are typed', () => {
    expect(normalizeRecoveryCode('abcde fghjk')).toBe('ABCDEFGHJK');
    expect(hashRecoveryCode('abcde-fghjk')).toBe(
      hashRecoveryCode('ABCDEFGHJK'),
    );
    expect(normalizeRecoveryCode('123456')).toBe(null);
  });
});
