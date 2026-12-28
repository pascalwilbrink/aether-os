import { describe, expect, it } from 'vitest';

import { isValidSvixSignature, svixSignature } from './svix-signature.js';

const secret = `whsec_${Buffer.from('a-test-secret-of-some-length').toString('base64')}`;
const body = Buffer.from('{"event":"bot.done"}');
const now = Date.UTC(2026, 11, 28, 12, 0, 0);
const timestamp = String(now / 1000);

describe('svix signatures', () => {
  it('accepts a delivery signed with the secret', () => {
    const signature = svixSignature(secret, 'msg_1', timestamp, body);
    expect(
      isValidSvixSignature(
        secret,
        { id: 'msg_1', timestamp, signature, body },
        now,
      ),
    ).toBe(true);
  });

  it('accepts any of several signatures', () => {
    const signature = `v1,bm9wZQ== ${svixSignature(secret, 'msg_1', timestamp, body)}`;
    expect(
      isValidSvixSignature(
        secret,
        { id: 'msg_1', timestamp, signature, body },
        now,
      ),
    ).toBe(true);
  });

  it('refuses another body, another ID or another secret', () => {
    const signature = svixSignature(secret, 'msg_1', timestamp, body);
    expect(
      isValidSvixSignature(
        secret,
        { id: 'msg_1', timestamp, signature, body: Buffer.from('{}') },
        now,
      ),
    ).toBe(false);
    expect(
      isValidSvixSignature(
        secret,
        { id: 'msg_2', timestamp, signature, body },
        now,
      ),
    ).toBe(false);
    expect(
      isValidSvixSignature(
        'whsec_b3RoZXI=',
        { id: 'msg_1', timestamp, signature, body },
        now,
      ),
    ).toBe(false);
  });

  it('refuses a delivery more than five minutes old', () => {
    const old = String(now / 1000 - 301);
    const signature = svixSignature(secret, 'msg_1', old, body);
    expect(
      isValidSvixSignature(
        secret,
        { id: 'msg_1', timestamp: old, signature, body },
        now,
      ),
    ).toBe(false);
  });
});
