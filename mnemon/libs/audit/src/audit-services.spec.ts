import { AUDITED_SERVICES, auditedRoutingKeys } from './audit-services.js';

describe('auditedRoutingKeys', () => {
  it("binds every event of a service, but only Pistis's organization events", () => {
    expect(auditedRoutingKeys('polis')).toEqual(['#']);
    expect(auditedRoutingKeys('pistis')).toEqual([
      'service-account.*',
      'api-key.*',
      'sign-in.*',
    ]);
    // Never Pistis's user events: they carry names and email addresses.
    for (const key of auditedRoutingKeys('pistis')) {
      expect(key.startsWith('user.')).toBe(false);
    }
    expect(AUDITED_SERVICES).toContain('pistis');
  });
});
