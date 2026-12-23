import { describe, expect, it } from 'vitest';

import {
  hashEmailToken,
  isEmailToken,
  newEmailToken,
  passwordResetEmail,
  sameAddress,
  verificationEmail,
} from './email-tokens.js';
import { pagesBaseUrl } from './account-emails.service.js';

describe('email tokens', () => {
  it('are 256 random bits, recognised, and stored only as a hash', () => {
    const token = newEmailToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isEmailToken(token)).toBe(true);
    expect(newEmailToken()).not.toBe(token);
    expect(hashEmailToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEmailToken(token)).toBe(hashEmailToken(token));
    expect(isEmailToken('short')).toBe(false);
    expect(isEmailToken(`${token}/`)).toBe(false);
    expect(isEmailToken(undefined)).toBe(false);
  });

  it('compares addresses trimmed and lowercase, never two missing ones', () => {
    expect(sameAddress(' Ada@Example.com', 'ada@example.com ')).toBe(true);
    expect(sameAddress('ada@example.com', 'grace@example.com')).toBe(false);
    expect(sameAddress(null, null)).toBe(false);
    expect(sameAddress('', '')).toBe(false);
  });

  it('writes the emails with the link on its own line', () => {
    const link = 'https://pistis.example/account/reset-password?token=x';
    const reset = passwordResetEmail({ displayName: 'Ada', link, minutes: 30 });
    expect(reset.subject).toBe('Reset your Aether-os password');
    expect(reset.text.split('\n')).toContain(link);
    expect(reset.text).toContain('for 30 minutes');
    const verify = verificationEmail({ displayName: 'Ada', link, hours: 1 });
    expect(verify.text).toContain('for 1 hour.');
  });

  it("finds Pistis's pages from its issuer", () => {
    expect(pagesBaseUrl('http://localhost:3003/oidc')).toBe(
      'http://localhost:3003',
    );
    expect(pagesBaseUrl('https://auth.example.com/pistis/oidc/')).toBe(
      'https://auth.example.com/pistis',
    );
  });
});
