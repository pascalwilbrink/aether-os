import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import {
  convertFormat,
  htmlToMarkdown,
  toMarkdown,
  UnreadableFileError,
} from './attachment-conversion.js';

const fixture = (name: string) =>
  readFile(
    fileURLToPath(new URL(`../../../test/fixtures/${name}`, import.meta.url)),
  );

describe('converting attachments', () => {
  it('knows formats by type, then by name', () => {
    expect(convertFormat('text/markdown', 'a.md')).toBe('markdown');
    expect(convertFormat('text/plain; charset=utf-8', 'notes.md')).toBe(
      'markdown',
    );
    expect(convertFormat('text/plain', 'notes.txt')).toBe('text');
    expect(convertFormat('application/octet-stream', 'x.PDF')).toBe('pdf');
    expect(
      convertFormat(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'x',
      ),
    ).toBe('docx');
    expect(convertFormat('image/png', 'x.png')).toBeNull();
    expect(convertFormat('application/octet-stream', 'x.zip')).toBeNull();
  });

  it('turns HTML into Markdown, without scripts', () => {
    const markdown = htmlToMarkdown(
      `<h1>Travel</h1><script>alert(1)</script><p>Book <a href="https://x.org">trains</a>.</p>
       <ul><li>One</li><li>Two</li></ul>
       <table><thead><tr><th>Trip</th><th>Mode</th></tr></thead>
       <tbody><tr><td>Short</td><td>Train</td></tr></tbody></table>
       <img src="x.png" alt="A map">`,
    );
    expect(markdown).toContain('# Travel');
    expect(markdown).toContain('Book [trains](https://x.org).');
    expect(markdown).toMatch(/^- +One$/m);
    expect(markdown).toContain('| Trip | Mode |');
    expect(markdown).toContain('| Short | Train |');
    expect(markdown).toContain('_A map_');
    expect(markdown).not.toContain('alert');
  });

  it('keeps Markdown and text, and refuses what has no text', async () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    await expect(
      toMarkdown(encode('\uFEFF# A\r\n\r\n\r\n\r\nB  \r\n'), 'markdown'),
    ).resolves.toBe('# A\n\nB');
    await expect(toMarkdown(encode('  \n '), 'text')).rejects.toBeInstanceOf(
      UnreadableFileError,
    );
    await expect(
      toMarkdown(new Uint8Array([0xff, 0xfe, 0x00]), 'text'),
    ).rejects.toBeInstanceOf(UnreadableFileError);
    await expect(toMarkdown(encode('not a pdf'), 'pdf')).rejects.toBeInstanceOf(
      UnreadableFileError,
    );
  });

  it('reads Word and PDF files', async () => {
    const word = await toMarkdown(await fixture('checklist.docx'), 'docx');
    expect(word.length).toBeGreaterThan(10);
    const pdf = await toMarkdown(await fixture('two-pages.pdf'), 'pdf');
    expect(pdf).toMatch(/\S\n\n\S/);
  });
});
