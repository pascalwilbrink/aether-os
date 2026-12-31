import { Logger } from '@nestjs/common';

import {
  createPylonHttpClient,
  fetchFailure,
  PylonApi,
  ServiceTokens,
} from '@seshat/core';

import { PageReader, PageReaderError } from './page-reader.js';
import { renderPdfPages, type RenderedPages } from './pdf-pages.js';

export interface PylonPageReaderOptions {
  baseUrl: string;
  /** `<provider>/<model>` of Pylon's catalogue, a chat model taking images. */
  model: string;
  maxPages: number;
  scale: number;
  /** Per page: a model reading a page can take a while. */
  timeoutMs?: number;
}

/** Statuses that mean the configuration has to change, not the moment. */
const FOR_GOOD = new Set([400, 403, 404, 409]);

/**
 * `PageReader` over Pylon's `readImageText` (`POST …/projects/{id}/
 * image-texts`, purpose `knowledge`) with Seshat's own token: each page
 * rendered (`renderPdfPages`) and read in turn. A refused token is renewed
 * once. Pylon refusing for good (no key, a model that isn't there or
 * doesn't take images: 400/403/404/409) isn't retryable; a budget that ran
 * out (402), 5xx and no answer are. Pages past `maxPages` are left out,
 * and the text says so.
 */
export class PylonPageReader extends PageReader {
  private readonly logger = new Logger(PylonPageReader.name);
  private readonly client: ReturnType<typeof createPylonHttpClient>;
  readonly model: string;
  private readonly provider: string;
  private readonly modelId: string;

  constructor(
    private readonly options: PylonPageReaderOptions,
    private readonly tokens: ServiceTokens,
    private readonly render: (
      bytes: Uint8Array,
      options: { maxPages: number; scale: number },
    ) => Promise<RenderedPages> = renderPdfPages,
  ) {
    super();
    const timeoutMs = options.timeoutMs ?? 120_000;
    this.model = options.model;
    const slash = options.model.indexOf('/');
    this.provider = options.model.slice(0, slash);
    this.modelId = options.model.slice(slash + 1);
    this.client = createPylonHttpClient({
      baseUrl: options.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async read(
    organizationId: string,
    projectId: string,
    pdf: Uint8Array,
  ): Promise<string> {
    let rendered: RenderedPages;
    try {
      rendered = await this.render(pdf, {
        maxPages: this.options.maxPages,
        scale: this.options.scale,
      });
    } catch (error) {
      throw new PageReaderError(
        `The PDF's pages can't be rendered (${error instanceof Error ? error.message : String(error)})`,
        false,
      );
    }
    const texts: string[] = [];
    for (const page of rendered.pages) {
      const text = await this.readPage(organizationId, projectId, page);
      if (text.trim()) texts.push(text.trim());
    }
    if (rendered.total > rendered.pages.length) {
      texts.push(
        `(Only the first ${rendered.pages.length} of ${rendered.total} pages were read.)`,
      );
    }
    return texts.join('\n\n');
  }

  private async readPage(
    organizationId: string,
    projectId: string,
    png: Uint8Array,
  ): Promise<string> {
    let refreshed = false;
    for (;;) {
      let result: Awaited<ReturnType<typeof PylonApi.readImageText>>;
      try {
        result = await PylonApi.readImageText({
          client: this.client,
          path: { organizationId, projectId },
          headers: { 'X-Aether-Purpose': 'knowledge' },
          body: {
            provider: this.provider as PylonApi.ModelProvider,
            model: this.modelId,
            image: {
              mediaType: 'image/png',
              data: Buffer.from(png).toString('base64'),
            },
          },
        });
      } catch (error) {
        throw this.failed(fetchFailure(error), true);
      }
      const { data, error, response } = result;
      if (!response) {
        throw this.failed(fetchFailure(error), true);
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      if (response.ok && data) {
        return data.text;
      }
      const problem = (error ?? {}) as { code?: string; detail?: string };
      const reason = `Pylon answered ${response.status}${problem.code ? ` ${problem.code}` : ''}${problem.detail ? `: ${problem.detail}` : ''}`;
      throw this.failed(reason, !FOR_GOOD.has(response.status));
    }
  }

  private failed(reason: string, retryable: boolean): PageReaderError {
    this.logger.warn(`Reading a page failed: ${reason}`);
    return new PageReaderError(reason, retryable);
  }
}
