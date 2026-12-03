import { Logger, ServiceUnavailableException } from '@nestjs/common';

import { ProblemException } from '@initium/core';

import { isUpstreamProblem, upstreamCall } from './upstream-call.js';

const logger = new Logger('test');
const answer = (status: number, data?: unknown, error?: unknown) => () =>
  Promise.resolve({ data, error, response: new Response(null, { status }) });

const caught = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected an error');
};

describe('upstreamCall', () => {
  beforeAll(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('returns a 2xx answer’s body', async () => {
    await expect(
      upstreamCall('Polis', answer(201, { id: 'x' }), logger),
    ).resolves.toEqual({ id: 'x' });
  });

  it('passes refusals on with their status and code', async () => {
    const error = await caught(
      upstreamCall(
        'Polis',
        answer(409, undefined, { code: 'TEAM_SLUG_TAKEN', detail: 'Taken.' }),
        logger,
      ),
    );
    expect(error).toBeInstanceOf(ProblemException);
    expect(error).toMatchObject({
      status: 409,
      code: 'TEAM_SLUG_TAKEN',
      message: 'Polis: Taken.',
    });
    expect(isUpstreamProblem(error, 'TEAM_SLUG_TAKEN')).toBe(true);
    // A token Initium accepted but Pylon refused is a 403.
    expect(
      await caught(upstreamCall('Pylon', answer(401, undefined, {}), logger)),
    ).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('turns failures and no answer into 503', async () => {
    expect(
      await caught(upstreamCall('Polis', answer(502), logger)),
    ).toBeInstanceOf(ServiceUnavailableException);
    expect(
      await caught(
        upstreamCall(
          'Polis',
          () => Promise.resolve({ error: new TypeError('fetch failed') }),
          logger,
        ),
      ),
    ).toBeInstanceOf(ServiceUnavailableException);
    expect(
      await caught(
        upstreamCall('Polis', () => Promise.reject(new Error('boom')), logger),
      ),
    ).toBeInstanceOf(ServiceUnavailableException);
  });
});
