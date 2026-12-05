import { nextPolicySetVersionStatus } from './policy-set-transitions.js';

describe('nextPolicySetVersionStatus', () => {
  it('publishes drafts, and the published version again', () => {
    expect(nextPolicySetVersionStatus('draft', 'publish')).toBe('published');
    expect(nextPolicySetVersionStatus('published', 'publish')).toBe(
      'published',
    );
    expect(nextPolicySetVersionStatus('deprecated', 'publish')).toBeNull();
  });

  it('deprecates only what was published', () => {
    expect(nextPolicySetVersionStatus('published', 'deprecate')).toBe(
      'deprecated',
    );
    expect(nextPolicySetVersionStatus('deprecated', 'deprecate')).toBe(
      'deprecated',
    );
    expect(nextPolicySetVersionStatus('draft', 'deprecate')).toBeNull();
  });
});
