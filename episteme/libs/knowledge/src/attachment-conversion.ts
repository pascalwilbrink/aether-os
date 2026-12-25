import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { extractText, getDocumentProxy } from 'unpdf';

/** The largest file converted into a draft's Markdown. */
export const MAX_CONVERT_BYTES = 10 * 1024 * 1024;

export type ConvertFormat = 'markdown' | 'text' | 'html' | 'docx' | 'pdf';

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** What a file is, by its content type, then its name; null: not converted. */
export function convertFormat(
  contentType: string,
  fileName: string,
): ConvertFormat | null {
  const type = contentType.split(';')[0].trim().toLowerCase();
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  if (type === 'text/markdown' || type === 'text/x-markdown') return 'markdown';
  if (type === 'text/html' || type === 'application/xhtml+xml') return 'html';
  if (type === DOCX) return 'docx';
  if (type === 'application/pdf') return 'pdf';
  if (type === 'text/plain' || type === 'text/csv') {
    return extension === 'md' || extension === 'markdown' ? 'markdown' : 'text';
  }
  // A generic type: go by the name.
  if (type === 'application/octet-stream' || type === '') {
    const byName: Record<string, ConvertFormat> = {
      md: 'markdown',
      markdown: 'markdown',
      txt: 'text',
      html: 'html',
      htm: 'html',
      docx: 'docx',
      pdf: 'pdf',
    };
    return byName[extension] ?? null;
  }
  return null;
}

/** Converting failed: the file isn't what it says, or has no text. */
export class UnreadableFileError extends Error {}

function turndown(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '_',
  });
  service.use(gfm);
  // Scripts, styles and images carry nothing a draft should hold.
  service.remove(['script', 'style', 'noscript', 'iframe', 'object']);
  service.addRule('images', {
    filter: 'img',
    replacement: (_content, node) => {
      const alt = (node as { getAttribute(name: string): string | null })
        .getAttribute('alt')
        ?.trim();
      return alt ? `_${alt}_` : '';
    },
  });
  return service;
}

/** HTML as Markdown: headings, lists, links, tables; nothing executable. */
export function htmlToMarkdown(html: string): string {
  return tidy(turndown().turndown(html));
}

/**
 * The file's bytes as Markdown: Markdown and text as they are, HTML and
 * Word as Markdown, PDF as its text (pages apart by a blank line).
 */
export async function toMarkdown(
  bytes: Uint8Array,
  format: ConvertFormat,
): Promise<string> {
  let markdown: string;
  try {
    switch (format) {
      case 'markdown':
      case 'text':
        markdown = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        break;
      case 'html':
        markdown = htmlToMarkdown(new TextDecoder('utf-8').decode(bytes));
        break;
      case 'docx': {
        const { value } = await mammoth.convertToHtml({
          buffer: Buffer.from(bytes),
        });
        markdown = htmlToMarkdown(value);
        break;
      }
      case 'pdf': {
        const pdf = await getDocumentProxy(new Uint8Array(bytes));
        const { text } = await extractText(pdf, { mergePages: false });
        markdown = (text as string[])
          .map((page) => page.trim())
          .filter(Boolean)
          .join('\n\n');
        break;
      }
    }
  } catch (error) {
    throw new UnreadableFileError(
      error instanceof Error ? error.message : String(error),
    );
  }
  markdown = tidy(markdown.replace(/^\uFEFF/, ''));
  if (!markdown) throw new UnreadableFileError('The file has no text.');
  return markdown;
}

/** Line endings `\n`, no trailing spaces, at most one blank line in a row. */
function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
