import { describe, expect, it } from 'vitest';

import {
  forgotPasswordPage,
  resetPasswordPage,
  safeReturnPath,
  signInPage,
} from './pages.js';

describe('account pages', () => {
  it('only send people back to a sign-in page', () => {
    expect(safeReturnPath('/interaction/abc_D-1')).toBe('/interaction/abc_D-1');
    expect(safeReturnPath('https://evil.example')).toBeNull();
    expect(safeReturnPath('//evil.example/interaction/x')).toBeNull();
    expect(safeReturnPath('/interaction/x/../../admin')).toBeNull();
    expect(safeReturnPath(['/interaction/x'])).toBeNull();
  });

  it('link the sign-in page to them, coming back to it', () => {
    const html = signInPage('uid123');
    expect(html).toContain(
      'href="/account/forgot-password?return=%2Finteraction%2Fuid123"',
    );
    expect(html).toContain('href="/account/verify-email?return=');
  });

  it('escape what they show', () => {
    expect(
      forgotPasswordPage({ login: '"><script>', returnTo: null }),
    ).not.toContain('<script>');
    expect(resetPasswordPage({ token: 'abc', error: '<b>' })).toContain(
      '&lt;b&gt;',
    );
  });
});
