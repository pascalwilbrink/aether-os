import {
  audienceOf,
  callerKeys,
  isOpenTo,
  normalizeAccess,
  OPEN_ACCESS,
} from './access.js';

describe('access', () => {
  const stewards = [{ role: 'owner' as const, personId: 'p-owner' }];

  it('has no audience while open to the organization', () => {
    expect(audienceOf(OPEN_ACCESS, stewards)).toEqual([]);
    expect(isOpenTo(false, [], [])).toBe(true);
  });

  it('opens a restricted resource to its list and its stewards', () => {
    const access = normalizeAccess({
      mode: 'restricted',
      persons: ['p2', 'p1', 'p1'],
      teams: ['t1'],
      departments: ['d1'],
      serviceAccounts: ['sa1'],
    });
    expect(access.persons).toEqual(['p1', 'p2']);
    const audience = audienceOf(access, stewards);
    expect(audience).toEqual([
      'account:sa1',
      'department:d1',
      'person:p-owner',
      'person:p1',
      'person:p2',
      'team:t1',
    ]);
    const keys = (persons: string[], teams: string[], departments: string[]) =>
      callerKeys({ sub: 'u1', persons, teams, departments });
    expect(isOpenTo(true, audience, keys(['p-owner'], [], []))).toBe(true);
    expect(isOpenTo(true, audience, keys(['other'], ['t1'], []))).toBe(true);
    expect(isOpenTo(true, audience, keys([], [], ['d1']))).toBe(true);
    expect(
      isOpenTo(
        true,
        audience,
        callerKeys({ sub: 'sa1', persons: [], teams: [], departments: [] }),
      ),
    ).toBe(true);
    expect(isOpenTo(true, audience, keys(['other'], ['t2'], ['d2']))).toBe(
      false,
    );
  });
});
