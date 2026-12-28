import { describe, expect, it } from 'vitest';

import { upstreamAmr, upstreamUsedMfa } from './upstream-sign-in.service.js';

const PAPE = 'http://schemas.openid.net/pape/policies/2007/06/multi-factor';

describe("an upstream provider's second factor (docs/mfa.md)", () => {
  it('reads it from amr: `mfa`, or methods of two kinds', () => {
    expect(upstreamUsedMfa({ amr: ['mfa'] }, [])).toBe(true);
    expect(upstreamUsedMfa({ amr: ['pwd', 'otp'] }, [])).toBe(true);
    expect(upstreamUsedMfa({ amr: ['hwk', 'fpt'] }, [])).toBe(true);
    expect(upstreamUsedMfa({ amr: ['pwd'] }, [])).toBe(false);
    expect(upstreamUsedMfa({ amr: ['hwk', 'swk'] }, [])).toBe(false);
    expect(upstreamUsedMfa({ amr: 'mfa' }, [])).toBe(false);
    expect(upstreamUsedMfa({}, [])).toBe(false);
  });

  it('reads it from an acr the provider names', () => {
    expect(upstreamUsedMfa({ acr: PAPE }, [PAPE])).toBe(true);
    expect(upstreamUsedMfa({ acr: PAPE }, [])).toBe(false);
    expect(upstreamUsedMfa({ acr: '1' }, [PAPE])).toBe(false);
  });

  it('records `fed`, and `mfa` only from a provider trusted with it', () => {
    const trusted = { secondFactor: 'provider' as const, mfaAcrValues: [] };
    const strict = { secondFactor: 'pistis' as const, mfaAcrValues: [] };
    expect(upstreamAmr({ amr: ['pwd', 'mfa'] }, trusted)).toEqual([
      'fed',
      'mfa',
    ]);
    expect(upstreamAmr({ amr: ['pwd'] }, trusted)).toEqual(['fed']);
    expect(upstreamAmr({ amr: ['pwd', 'mfa'] }, strict)).toEqual(['fed']);
  });
});
