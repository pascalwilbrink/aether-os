import { describe, expect, it } from 'vitest';

import { CookieJar } from './sign-in.ts';

describe('CookieJar', () => {
  it('keeps names and values, and forgets cookies that expire', () => {
    const jar = new CookieJar();
    jar.store([
      '_interaction=abc; path=/interaction/x; httponly',
      '_session=s1; path=/; httponly',
    ]);
    expect(jar.header()).toBe('_interaction=abc; _session=s1');

    jar.store([
      '_interaction=; path=/interaction/x; max-age=0',
      '_session=s2; path=/',
    ]);
    expect(jar.header()).toBe('_session=s2');
  });
});
