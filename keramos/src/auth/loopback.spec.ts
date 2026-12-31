import { listenOnLoopback } from './loopback.js';

describe('the loopback listener', () => {
  it('ends only on /callback with the expected state', async () => {
    const loopback = await listenOnLoopback(() => 'right');
    try {
      expect(loopback.redirectUri).toMatch(
        /^http:\/\/127\.0\.0\.1:\d+\/callback$/,
      );
      const base = loopback.redirectUri.replace('/callback', '');
      expect((await fetch(`${base}/favicon.ico`)).status).toBe(404);
      expect(
        (await fetch(`${loopback.redirectUri}?code=x&state=wrong`)).status,
      ).toBe(404);
      const page = await fetch(`${loopback.redirectUri}?code=abc&state=right`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('Signed in to Keramos');
      const callback = await loopback.callback(1000);
      expect(callback.searchParams.get('code')).toBe('abc');
    } finally {
      await loopback.close();
    }
  });

  it('gives up after its timeout', async () => {
    const loopback = await listenOnLoopback(() => 'right');
    await expect(loopback.callback(50)).rejects.toThrow('Gave up waiting');
    await loopback.close();
  });
});
