import { eventTypeFilter, likePrefix } from './audit-query.js';

describe('eventTypeFilter', () => {
  it('takes a type ending in a dot as a prefix', () => {
    expect(eventTypeFilter('task.')).toEqual({ prefix: 'task.' });
    expect(eventTypeFilter('task.succeeded')).toEqual({
      exact: 'task.succeeded',
    });
  });
});

describe('likePrefix', () => {
  it('escapes LIKE wildcards', () => {
    expect(likePrefix('work_item.')).toBe('work\\_item.%');
    expect(likePrefix('a%b\\')).toBe('a\\%b\\\\%');
  });
});
