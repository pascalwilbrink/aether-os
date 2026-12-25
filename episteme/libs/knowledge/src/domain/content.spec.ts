import { canonicalContent, checksumOf, unifiedDiff } from './content.js';

describe('content', () => {
  it('checksums the canonical Markdown', () => {
    expect(canonicalContent('a\r\nb\rc\n')).toBe('a\nb\nc\n');
    expect(checksumOf('a\r\nb')).toBe(checksumOf('a\nb'));
    expect(checksumOf('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('diffs two versions', () => {
    const diff = unifiedDiff(
      { number: 1, content: '# Policy\n\nOld rule.\n' },
      { number: 2, content: '# Policy\n\nNew rule.\n' },
    );
    expect(diff).toContain('--- version 1');
    expect(diff).toContain('+++ version 2');
    expect(diff).toContain('-Old rule.');
    expect(diff).toContain('+New rule.');
    expect(
      unifiedDiff({ number: 1, content: 'x' }, { number: 2, content: 'x' }),
    ).toBe('');
  });
});

describe('content with fields', () => {
  it('keeps the Markdown-only checksum and covers fields in key order', () => {
    expect(checksumOf('x', null)).toBe(checksumOf('x'));
    expect(checksumOf('x', { a: 1, b: 2 })).toBe(
      checksumOf('x', { b: 2, a: 1 }),
    );
    expect(checksumOf('x', { a: 1 })).not.toBe(checksumOf('x'));
    expect(checksumOf('x', { a: 1 })).not.toBe(checksumOf('x', { a: 2 }));
  });

  it('covers ready attachments, in any order, only when there are some', () => {
    const a = { fileName: 'a.pdf', sha256: 'a'.repeat(64) };
    const b = { fileName: 'b.pdf', sha256: 'b'.repeat(64) };
    expect(checksumOf('x', null, [])).toBe(checksumOf('x'));
    expect(checksumOf('x', null, [a, b])).toBe(checksumOf('x', null, [b, a]));
    expect(checksumOf('x', null, [a])).not.toBe(checksumOf('x'));
    expect(checksumOf('x', null, [a])).not.toBe(
      checksumOf('x', null, [{ ...a, fileName: 'renamed.pdf' }]),
    );
  });

  it('diffs fields above the Markdown', () => {
    const diff = unifiedDiff(
      { number: 1, content: 'same', fields: { definition: 'Old.' } },
      { number: 2, content: 'same', fields: { definition: 'New.' } },
    );
    expect(diff).toContain('-  "definition": "Old."');
    expect(diff).toContain('+  "definition": "New."');
  });
});
