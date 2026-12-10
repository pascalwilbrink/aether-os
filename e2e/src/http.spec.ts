import { describe, expect, it } from 'vitest';

import { ApiError, eventually } from './http.ts';

describe('ApiError', () => {
  it('says what was refused, with the problem’s code, detail and errors', () => {
    const error = new ApiError('POST /v1/organizations', 400, {
      code: 'VALIDATION_FAILED',
      detail: 'The request is invalid',
      errors: [{ pointer: '/slug' }],
    });
    expect(error.message).toBe(
      'POST /v1/organizations: 400 VALIDATION_FAILED The request is invalid [{"pointer":"/slug"}]',
    );
    expect(error.code).toBe('VALIDATION_FAILED');
  });
});

describe('eventually', () => {
  it('tries until there is an answer', async () => {
    let tries = 0;
    await expect(
      eventually('a value', async () => (++tries < 3 ? undefined : 'done'), {
        timeoutMs: 1000,
        everyMs: 1,
      }),
    ).resolves.toBe('done');
    expect(tries).toBe(3);
  });

  it('gives up with the last error', async () => {
    await expect(
      eventually(
        'a value',
        async () => {
          throw new Error('still down');
        },
        { timeoutMs: 20, everyMs: 5 },
      ),
    ).rejects.toThrow('Gave up waiting for a value: still down');
  });
});
