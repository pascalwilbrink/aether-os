import { unifiedDiff } from './diff.js';

const numbered = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}`);
const text = (lines: string[]) => `${lines.join('\n')}\n`;

describe('unifiedDiff', () => {
  it('is empty for equal texts', () => {
    expect(unifiedDiff('a.ts', 'x\n', 'x\n')).toEqual([]);
  });

  it('adds a whole new file', () => {
    expect(unifiedDiff('a.ts', null, 'one\ntwo\n')).toEqual([
      '--- /dev/null',
      '+++ b/a.ts',
      '@@ -0,0 +1,2 @@',
      '+one',
      '+two',
    ]);
  });

  it('shows a change with three lines of context', () => {
    const before = numbered(10);
    const after = [...before];
    after[4] = 'changed';
    expect(unifiedDiff('a.ts', text(before), text(after))).toEqual([
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -2,7 +2,7 @@',
      ' line 2',
      ' line 3',
      ' line 4',
      '-line 5',
      '+changed',
      ' line 6',
      ' line 7',
      ' line 8',
    ]);
  });

  it('keeps distant changes in separate hunks, and counts insertions', () => {
    const before = numbered(20);
    const after = [...before];
    after.splice(1, 0, 'inserted');
    after.splice(18, 1);
    const lines = unifiedDiff('a.ts', text(before), text(after));
    expect(lines.filter((line) => line.startsWith('@@'))).toEqual([
      '@@ -1,4 +1,5 @@',
      '@@ -15,6 +16,5 @@',
    ]);
  });

  it('says when only the final newline differs', () => {
    expect(unifiedDiff('a.ts', 'x', 'x\n')).toEqual([
      '--- a/a.ts',
      '+++ b/a.ts',
      '\\ only the final newline differs',
    ]);
  });
});
