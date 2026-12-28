import { describe, expect, it } from 'vitest';

import {
  factorKindLabel,
  forgotPasswordPage,
  resetPasswordPage,
  safeReturnPath,
  secondFactorPage,
  signInPage,
} from './pages.js';
import { amrOf } from './second-factor-sign-in.js';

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

  it('embeds passkey options without letting them end the script', () => {
    const html = secondFactorPage('uid', {
      passkey: {
        options: { challenge: 'c', rpId: '</script><script>alert(1)</script>' },
        challengeId: 'id-1',
      },
    });
    expect(html).toContain('id="passkey-options"');
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('\\u003c/script>');
    expect(secondFactorPage('uid')).not.toContain('passkey');
  });

  it('names factors and their amr', () => {
    expect(factorKindLabel({ kind: 'totp', backedUp: null })).toBe(
      'Authenticator app',
    );
    expect(factorKindLabel({ kind: 'webauthn', backedUp: true })).toBe(
      'Passkey (synced)',
    );
    expect(amrOf({ method: 'webauthn', backedUp: false })).toEqual([
      'pwd',
      'hwk',
      'mfa',
    ]);
    expect(amrOf({ method: 'webauthn', backedUp: true })).toEqual([
      'pwd',
      'swk',
      'mfa',
    ]);
  });
});
