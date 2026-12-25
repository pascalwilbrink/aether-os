import {
  nextVersionStatus,
  type VersionAction,
  type VersionStatus,
} from './version-transitions.js';

const STATUSES: VersionStatus[] = ['draft', 'published', 'deprecated'];
const ACTIONS: VersionAction[] = ['publish', 'deprecate'];

const EXPECTED: Record<string, VersionStatus | null> = {
  'draft publish': 'published',
  'draft deprecate': null,
  'published publish': 'published',
  'published deprecate': 'deprecated',
  'deprecated publish': null,
  'deprecated deprecate': 'deprecated',
};

describe('nextVersionStatus', () => {
  for (const status of STATUSES) {
    for (const action of ACTIONS) {
      it(`${action} on ${status}`, () => {
        expect(nextVersionStatus(status, action)).toBe(
          EXPECTED[`${status} ${action}`],
        );
      });
    }
  }
});
