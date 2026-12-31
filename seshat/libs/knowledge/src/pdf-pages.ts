import { getDocumentProxy, renderPageAsImage } from 'unpdf';

export interface RenderedPages {
  /** Each page as a PNG, in order. */
  pages: Uint8Array[];
  /** How many pages the PDF has, rendered or not. */
  total: number;
}

/**
 * A PDF's first `maxPages` pages rendered as PNGs (PDF.js on
 * `@napi-rs/canvas`), `scale` times their size in points. One page is
 * rendered at a time, so memory stays one page's.
 */
export async function renderPdfPages(
  bytes: Uint8Array,
  options: { maxPages: number; scale: number },
): Promise<RenderedPages> {
  // PDF.js takes the buffer over: give it a copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const total = pdf.numPages;
    const pages: Uint8Array[] = [];
    for (
      let number = 1;
      number <= Math.min(total, options.maxPages);
      number++
    ) {
      pages.push(
        await renderPageAsImage(pdf, number, {
          canvasImport: () => import('@napi-rs/canvas'),
          scale: options.scale,
        }),
      );
    }
    return { pages, total };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
