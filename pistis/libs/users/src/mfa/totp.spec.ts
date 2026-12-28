import { describe, expect, it } from 'vitest';

import {
  base32Encode,
  hotp,
  matchTotp,
  normalizeTotpCode,
  otpauthUri,
  totpStep,
} from './totp.js';

// RFC 6238, Appendix B: SHA-1 with the 20-byte ASCII secret, 8 digits.
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');
const RFC_VECTORS: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP', () => {
  it.each(RFC_VECTORS)('matches RFC 6238 at %i seconds', (seconds, code) => {
    expect(hotp(RFC_SECRET, totpStep(seconds * 1000), 8)).toBe(code);
  });

  it('matches RFC 4226 (HOTP) for the first counters', () => {
    expect([0, 1, 2, 3, 9].map((counter) => hotp(RFC_SECRET, counter))).toEqual(
      ['755224', '287082', '359152', '969429', '520489'],
    );
  });

  it('accepts a code a step either side, never the same step twice', () => {
    const now = 1_798_400_000_000;
    const step = totpStep(now);
    const previous = hotp(RFC_SECRET, step - 1);
    expect(matchTotp(RFC_SECRET, previous, now, null)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step + 1), now, null)).toBe(
      step + 1,
    );
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, step - 2), now, null)).toBe(
      null,
    );
    // Used already, and anything older.
    expect(matchTotp(RFC_SECRET, previous, now, step - 1)).toBe(null);
    expect(matchTotp(RFC_SECRET, previous, now, step)).toBe(null);
  });

  it('reads typed codes', () => {
    expect(normalizeTotpCode(' 123 456 ')).toBe('123456');
    expect(normalizeTotpCode('12345')).toBe(null);
    expect(normalizeTotpCode('ABCDEF-GHJK')).toBe(null);
  });

  it('encodes secrets as base32 for apps', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(otpauthUri(RFC_SECRET, 'ada@example.com')).toBe(
      'otpauth://totp/Aether-os:ada%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Aether-os&algorithm=SHA1&digits=6&period=30',
    );
  });
});
