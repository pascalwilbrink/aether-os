import { readFileSync } from 'node:fs';

import { chunkText } from './chunks.js';
import { zipSync } from 'fflate';

import { extractText, htmlToText } from './document-text.js';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('extractText', () => {
  it('reads text types, and generic ones by their extension', async () => {
    expect(
      await extractText(
        bytes('# Title\r\n\r\n\r\n\r\nBody  '),
        'text/markdown',
        'a.md',
      ),
    ).toEqual({
      kind: 'text',
      text: '# Title\n\nBody',
    });
    expect(
      await extractText(bytes('{"a":1}'), 'application/json', 'a.json'),
    ).toEqual({
      kind: 'text',
      text: '{"a":1}',
    });
    expect(
      await extractText(
        bytes('notes'),
        'application/octet-stream',
        'notes.txt',
      ),
    ).toEqual({ kind: 'text', text: 'notes' });
    expect(
      await extractText(bytes('x'), 'text/plain; charset=utf-8', 'a'),
    ).toEqual({
      kind: 'text',
      text: 'x',
    });
  });

  it('keeps images, archives, old .doc and unknown types as unsupported', async () => {
    for (const [type, name] of [
      ['image/png', 'a.png'],
      ['application/zip', 'a.zip'],
      ['application/msword', 'a.doc'],
    ]) {
      expect(await extractText(bytes('x'), type, name)).toEqual({
        kind: 'unsupported',
      });
    }
    expect(
      await extractText(bytes('x'), 'application/octet-stream', 'a.bin'),
    ).toEqual({ kind: 'unsupported' });
  });

  const fixture = (name: string) =>
    new Uint8Array(
      readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url)),
    );

  it("reads a PDF's text layer, pages apart", async () => {
    const expected = {
      kind: 'text',
      text: 'Billing runbook\n\nRefunds go through the payments team.\nThey take three days.',
    };
    expect(
      await extractText(
        fixture('two-pages.pdf'),
        'application/pdf',
        'runbook.pdf',
      ),
    ).toEqual(expected);
    // A generic type, by its name.
    expect(
      await extractText(
        fixture('two-pages.pdf'),
        'application/octet-stream',
        'runbook.PDF',
      ),
    ).toEqual(expected);
  });

  it('says a PDF without text is scanned, and why a damaged one is unreadable', async () => {
    expect(
      await extractText(fixture('no-text.pdf'), 'application/pdf', 'scan.pdf'),
    ).toEqual({
      kind: 'scanned',
      reason: expect.stringContaining('no text layer'),
    });
    expect(
      await extractText(fixture('broken.pdf'), 'application/pdf', 'broken.pdf'),
    ).toEqual({
      kind: 'unreadable',
      reason: expect.stringContaining("The PDF can't be read"),
    });
  });

  it("reads a Word document's text", async () => {
    const docx =
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    expect(
      await extractText(fixture('checklist.docx'), docx, 'checklist.docx'),
    ).toEqual({
      kind: 'text',
      text: 'Deploy checklist\n\nRun the migrations before the release.',
    });
    expect(await extractText(bytes('not a zip'), docx, 'broken.docx')).toEqual({
      kind: 'unreadable',
      reason: expect.stringContaining("The Word document can't be read"),
    });
  });

  it('reads PowerPoint slides in order', async () => {
    const pptx = zip({
      'ppt/slides/slide10.xml': slide('Ten'),
      'ppt/slides/slide2.xml': slide('Two &amp; more', 'Second line'),
      'ppt/slides/slide1.xml': slide('One'),
      'ppt/media/image1.png': 'not read',
    });
    expect(
      await extractText(
        pptx,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'deck.pptx',
      ),
    ).toEqual({
      kind: 'text',
      text: 'Slide 1\nOne\n\nSlide 2\nTwo & more\nSecond line\n\nSlide 3\nTen',
    });
  });

  it('reads Excel sheets with shared, inline and plain cells', async () => {
    const xlsx = zip({
      'xl/workbook.xml':
        '<workbook><sheets><sheet name="Budget" sheetId="1"/><sheet name="Notes" sheetId="2"/></sheets></workbook>',
      'xl/sharedStrings.xml':
        '<sst><si><t>Item</t></si><si><r><t>Co</t></r><r><t>st</t></r></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Hosting</t></is></c><c r="B2"><v>12.5</v></c><c r="C2"/></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="b"><v>1</v></c></row></sheetData></worksheet>',
    });
    // Recognised by its extension too, when the type is generic.
    expect(
      await extractText(xlsx, 'application/octet-stream', 'budget.xlsx'),
    ).toEqual({
      kind: 'text',
      text: '## Budget\nItem\tCost\nHosting\t12.5\n\n## Notes\nTRUE',
    });
  });

  it('reads OpenDocument text, spreadsheets and presentations', async () => {
    const content = (body: string) =>
      zip({
        mimetype: 'x',
        'content.xml': `<office:document-content><office:body>${body}</office:body></office:document-content>`,
      });
    expect(
      await extractText(
        content(
          '<office:text><text:h>Runbook</text:h><text:p>Restart<text:s text:c="2"/>the &lt;api&gt;.<text:line-break/>Then check.</text:p></office:text>',
        ),
        'application/vnd.oasis.opendocument.text',
        'runbook.odt',
      ),
    ).toEqual({
      kind: 'text',
      text: 'Runbook\nRestart the <api>.\nThen check.',
    });
    expect(
      await extractText(
        content(
          '<office:spreadsheet><table:table><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet>',
        ),
        'application/vnd.oasis.opendocument.spreadsheet',
        'a.ods',
      ),
    ).toEqual({ kind: 'text', text: 'a\tb' });
    expect(
      await extractText(
        content(
          '<office:presentation><draw:page><text:p>First</text:p></draw:page><draw:page><text:p>Second</text:p></draw:page></office:presentation>',
        ),
        'application/vnd.oasis.opendocument.presentation',
        'deck.odp',
      ),
    ).toEqual({ kind: 'text', text: 'First\n\nSecond' });
  });

  it('says why an Office file is unreadable', async () => {
    const odt = 'application/vnd.oasis.opendocument.text';
    expect(await extractText(bytes('not a zip'), odt, 'a.odt')).toEqual({
      kind: 'unreadable',
      reason: expect.stringContaining("The odt file can't be read"),
    });
    expect(await extractText(zip({ other: 'x' }), odt, 'a.odt')).toEqual({
      kind: 'unreadable',
      reason: expect.stringContaining('no content.xml'),
    });
    expect(
      await extractText(
        zip({ 'ppt/slides/slide1.xml': '<p:sld/>' }),
        'application/octet-stream',
        'empty.pptx',
      ),
    ).toEqual({ kind: 'unreadable', reason: 'The pptx file has no text.' });
  });

  it('turns HTML into its text', async () => {
    expect(
      htmlToText(
        '<html><head><style>p{}</style><script>alert(1)</script></head><body><h1>Title</h1><p>Fish &amp; chips&#33; &lt;3</p><!-- no --></body></html>',
      )
        .replace(/\s+/g, ' ')
        .trim(),
    ).toBe('Title Fish & chips! <3');
    expect(
      (await extractText(bytes('<p>a</p><p>b</p>'), 'text/html', 'x')).kind,
    ).toBe('text');
  });
});

describe('chunkText', () => {
  it('keeps short text whole', () => {
    expect(chunkText('One.\n\nTwo.')).toEqual(['One.\n\nTwo.']);
  });

  it('packs paragraphs up to the limit, and starts a chunk at a heading', () => {
    const para = 'x'.repeat(40);
    const chunks = chunkText(
      [para, para, para, '## Next', para].join('\n\n'),
      100,
    );
    expect(chunks).toEqual([`${para}\n\n${para}`, para, `## Next\n\n${para}`]);
  });

  it('splits long paragraphs at sentences, then hard', () => {
    const sentence = 'A sentence that is long enough. ';
    const chunks = chunkText(sentence.repeat(10), 100);
    expect(chunks.every((chunk) => chunk.length <= 100)).toBe(true);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(
      sentence.repeat(10).trim().replace(/\s+/g, ' '),
    );
    expect(chunkText('y'.repeat(250), 100)).toEqual([
      'y'.repeat(100),
      'y'.repeat(100),
      'y'.repeat(50),
    ]);
  });

  it('has nothing for empty text', () => {
    expect(chunkText('  \n\n ')).toEqual([]);
  });
});

function zip(files: Record<string, string>): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [name, bytes(text)]),
    ),
  );
}

function slide(...paragraphs: string[]): string {
  return `<p:sld><p:cSld><p:spTree>${paragraphs
    .map((p) => `<a:p><a:r><a:t>${p}</a:t></a:r></a:p>`)
    .join('')}</p:spTree></p:cSld></p:sld>`;
}
