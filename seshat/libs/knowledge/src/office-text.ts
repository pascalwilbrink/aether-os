import { unzipSync } from 'fflate';

/**
 * Text from the Office formats that are zipped XML: PowerPoint `.pptx`
 * (each slide's text, slides in order), Excel `.xlsx` (each sheet's rows,
 * cells apart by tabs) and OpenDocument `.odt`, `.ods` and `.odp`
 * (`content.xml`'s paragraphs, cells and pages). Only the parts that hold
 * text are unpacked, and never more than `MAX_UNPACKED_BYTES` in all, so
 * a zip bomb stops early. Throws when the file isn't such a zip.
 */
export type OfficeFormat = 'pptx' | 'xlsx' | 'odt' | 'ods' | 'odp';

/** At most this much XML is unpacked from one file. */
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;

export const OFFICE_TYPES: Record<string, OfficeFormat> = {
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.oasis.opendocument.presentation': 'odp',
};

/** The format a file name's extension names, if it's one of these. */
export function officeFormatOf(fileName: string): OfficeFormat | null {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase();
  return extension && ['pptx', 'xlsx', 'odt', 'ods', 'odp'].includes(extension)
    ? (extension as OfficeFormat)
    : null;
}

export function officeText(bytes: Uint8Array, format: OfficeFormat): string {
  const wanted = (name: string): boolean => {
    switch (format) {
      case 'pptx':
        return /^ppt\/slides\/slide\d+\.xml$/.test(name);
      case 'xlsx':
        return (
          name === 'xl/workbook.xml' ||
          name === 'xl/sharedStrings.xml' ||
          /^xl\/worksheets\/sheet\d+\.xml$/.test(name)
        );
      default:
        return name === 'content.xml';
    }
  };
  let unpacked = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (!wanted(file.name)) return false;
      unpacked += file.originalSize;
      if (unpacked > MAX_UNPACKED_BYTES) {
        throw new Error('it unpacks to more than 64 MiB');
      }
      return true;
    },
  });
  const xml = (name: string): string | null =>
    files[name] ? new TextDecoder().decode(files[name]) : null;
  switch (format) {
    case 'pptx':
      return slides(files, xml);
    case 'xlsx':
      return sheets(files, xml);
    default: {
      const content = xml('content.xml');
      if (content === null) throw new Error('it has no content.xml');
      return openDocumentText(content);
    }
  }
}

/** Each slide's paragraphs, slides in their number's order. */
function slides(
  files: Record<string, Uint8Array>,
  xml: (name: string) => string | null,
): string {
  const names = numbered(Object.keys(files), /^ppt\/slides\/slide(\d+)\.xml$/);
  if (names.length === 0) throw new Error('it has no slides');
  return names
    .map((name, index) => {
      const paragraphs = [
        ...(xml(name) ?? '').matchAll(/<a:p\b[\s\S]*?<\/a:p>/g),
      ]
        .map((p) =>
          [...p[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
            .map((t) => decodeXml(t[1]))
            .join(''),
        )
        .filter((line) => line.trim());
      return paragraphs.length
        ? [`Slide ${index + 1}`, ...paragraphs].join('\n')
        : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

/** Each sheet's rows (cells apart by tabs), under the sheet's name. */
function sheets(
  files: Record<string, Uint8Array>,
  xml: (name: string) => string | null,
): string {
  const shared = [
    ...(xml('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[\s\S]*?<\/si>/g),
  ].map((si) =>
    [...si[0].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((t) => decodeXml(t[1]))
      .join(''),
  );
  const sheetNames = [
    ...(xml('xl/workbook.xml') ?? '').matchAll(
      /<sheet\b[^>]*\bname="([^"]*)"/g,
    ),
  ].map((m) => decodeXml(m[1]));
  const names = numbered(
    Object.keys(files),
    /^xl\/worksheets\/sheet(\d+)\.xml$/,
  );
  if (names.length === 0) throw new Error('it has no sheets');
  return names
    .map((name, index) => {
      const rows = [
        ...(xml(name) ?? '').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g),
      ]
        .map((row) =>
          [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
            .map((cell) => cellText(cell[1], cell[2] ?? '', shared))
            .join('\t')
            .replace(/\t+$/, ''),
        )
        .filter((line) => line.trim());
      return [`## ${sheetNames[index] ?? `Sheet ${index + 1}`}`, ...rows].join(
        '\n',
      );
    })
    .join('\n\n');
}

function cellText(attributes: string, inner: string, shared: string[]): string {
  const type = /\bt="([^"]*)"/.exec(attributes)?.[1];
  if (type === 'inlineStr') {
    return [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((t) => decodeXml(t[1]))
      .join('');
  }
  const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
  if (value === undefined) return '';
  if (type === 's') return shared[Number(value)] ?? '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  return decodeXml(value);
}

/**
 * OpenDocument's `content.xml` as text: a line per paragraph or heading,
 * table cells apart by tabs and rows by lines, pages and sheets apart by a
 * blank line.
 */
export function openDocumentText(content: string): string {
  const body =
    /<office:body\b[^>]*>([\s\S]*)<\/office:body>/.exec(content)?.[1] ??
    content;
  // A cell's paragraphs on one line, so cells stay apart by tabs only.
  const cells = body.replace(
    /(<table:table-cell\b[^>]*>)([\s\S]*?)(<\/table:table-cell>)/g,
    (_, open: string, inner: string, close: string) =>
      open +
      inner
        .replace(/<\/text:(p|h)>(?!$)/g, ' ')
        .replace(/<\/text:(p|h)>$/, '') +
      close,
  );
  return decodeXml(
    cells
      .replace(/<text:tab\s*\/>/g, '\t')
      .replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_, count?: string) =>
        ' '.repeat(Math.min(Number(count ?? 1), 100)),
      )
      .replace(/<\/(text:p|text:h)>/g, '\n')
      .replace(/<\/table:table-cell>/g, '\t')
      .replace(/<\/table:table-row>/g, '\n')
      .replace(/<\/(draw:page|table:table)>/g, '\n\n')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((line) => line.replace(/\t+$/, ''))
    .join('\n');
}

/** Names matching `pattern`, by the number it captures. */
function numbered(names: string[], pattern: RegExp): string[] {
  return names
    .map((name) => ({ name, n: Number(pattern.exec(name)?.[1] ?? NaN) }))
    .filter((entry) => Number.isFinite(entry.n))
    .sort((a, b) => a.n - b.n)
    .map((entry) => entry.name);
}

function decodeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (entity, code: string) => {
      switch (code.toLowerCase()) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
      }
      const value =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : entity;
    },
  );
}
