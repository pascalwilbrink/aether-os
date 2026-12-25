import { Logger, ServiceUnavailableException } from '@nestjs/common';

import {
  createLoculusHttpClient,
  fetchFailure,
  LoculusApi,
  ValidationProblemException,
  type ServiceTokens,
} from '@episteme/core';

import { fileTooLarge } from './knowledge.errors.js';

/** A file declared in the store: where to upload it. */
export interface DeclaredFile {
  fileId: string;
  upload: {
    url: string;
    method: 'PUT';
    headers: Record<string, string>;
    expiresAt: string;
  };
}

export interface FileToDeclare {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Where attachments' bytes are kept: the organization's own files in
 * Loculus (`LoculusAttachmentFiles`). Never called inside a transaction
 * holding locks longer than the call needs; a store that doesn't answer is
 * a 503.
 */
export abstract class AttachmentFiles {
  /** Declares a file and signs its upload (400 when the store won't keep it). */
  abstract declare(
    organizationId: string,
    file: FileToDeclare,
  ): Promise<DeclaredFile>;

  /** Whether the store now holds exactly what was declared. */
  abstract complete(organizationId: string, fileId: string): Promise<boolean>;

  /** A signed download (an attachment, never shown inline). */
  abstract download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }>;

  /**
   * The file's bytes, through a fresh signed download; 503 when the store
   * doesn't answer, `FILE_TOO_LARGE` beyond `maxBytes`.
   */
  abstract read(
    organizationId: string,
    fileId: string,
    maxBytes: number,
  ): Promise<Uint8Array>;

  /** Deletes the file; one already gone is fine. */
  abstract remove(organizationId: string, fileId: string): Promise<void>;
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(
    `Attachments can't be reached right now (${reason}). Try again in a moment.`,
  );

/** Without `LOCULUS_URL`: every call is a 503. */
export class UnconfiguredAttachmentFiles extends AttachmentFiles {
  declare(): Promise<DeclaredFile> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  complete(): Promise<boolean> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  download(): Promise<{ url: string; expiresAt: string }> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  read(): Promise<Uint8Array> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  remove(): Promise<void> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
}

interface Answer<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * `AttachmentFiles` over Loculus's organization files, with Episteme's own
 * token (`files:manage`). A refused token is renewed once; every call but
 * declaring is retried once on a network error.
 */
export class LoculusAttachmentFiles extends AttachmentFiles {
  private readonly logger = new Logger(LoculusAttachmentFiles.name);
  private readonly client: ReturnType<typeof createLoculusHttpClient>;

  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    timeoutMs = 5000,
    private readonly readTimeoutMs = 30_000,
  ) {
    super();
    this.client = createLoculusHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async declare(
    organizationId: string,
    file: FileToDeclare,
  ): Promise<DeclaredFile> {
    const answer = await this.call(
      () =>
        LoculusApi.createOrganizationFile({
          client: this.client,
          path: { organizationId },
          body: file,
        }),
      false,
    );
    if (
      answer.response.status === 409 &&
      codeOf(answer.error) === 'FILE_TOO_LARGE'
    ) {
      throw new ValidationProblemException([
        {
          pointer: '/sizeBytes',
          parameter: null,
          code: 'TOO_LARGE',
          detail: detailOf(answer.error) ?? 'The file is too large.',
        },
      ]);
    }
    const data = this.ok(answer);
    return { fileId: data.file.id, upload: data.upload };
  }

  async complete(organizationId: string, fileId: string): Promise<boolean> {
    const answer = await this.call(() =>
      LoculusApi.completeOrganizationFile({
        client: this.client,
        path: { organizationId, fileId },
      }),
    );
    if (
      answer.response.status === 409 &&
      codeOf(answer.error) === 'FILE_UPLOAD_INCOMPLETE'
    ) {
      return false;
    }
    return this.ok(answer).status === 'available';
  }

  async download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.ok(
      await this.call(() =>
        LoculusApi.getOrganizationFileDownload({
          client: this.client,
          path: { organizationId, fileId },
        }),
      ),
    );
  }

  async read(
    organizationId: string,
    fileId: string,
    maxBytes: number,
  ): Promise<Uint8Array> {
    const { url } = await this.download(organizationId, fileId);
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.readTimeoutMs),
      });
    } catch (error) {
      throw unavailable(`the storage didn't answer: ${fetchFailure(error)}`);
    }
    if (!response.ok) {
      this.logger.warn(`The storage answered ${response.status}`);
      throw unavailable(`the storage answered ${response.status}`);
    }
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > maxBytes) {
      await response.body?.cancel();
      throw fileTooLarge(maxBytes);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw fileTooLarge(maxBytes);
    return bytes;
  }

  async remove(organizationId: string, fileId: string): Promise<void> {
    const answer = await this.call(() =>
      LoculusApi.deleteOrganizationFile({
        client: this.client,
        path: { organizationId, fileId },
      }),
    );
    if (!answer.response.ok && answer.response.status !== 404) {
      this.fail(answer.response.status);
    }
  }

  private ok<T>(answer: Answer<T> & { response: Response }): T {
    if (!answer.response.ok || answer.data === undefined) {
      this.fail(answer.response.status);
    }
    return answer.data as T;
  }

  private fail(status: number): never {
    this.logger.warn(`Loculus answered ${status}`);
    throw unavailable(`Loculus answered ${status}`);
  }

  private async call<T>(
    request: () => Promise<Answer<T>>,
    retry = true,
  ): Promise<Answer<T> & { response: Response }> {
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      const answer = await request().catch((error: unknown): Answer<T> => ({
        error,
      }));
      const response = answer.response;
      if (response) {
        if (response.status === 401 && !refreshed) {
          refreshed = true;
          attempt--;
          this.tokens.invalidate();
          continue;
        }
        return { ...answer, response };
      }
      if (!retry || attempt >= 2) {
        const reason = fetchFailure(answer.error);
        this.logger.warn(`Loculus didn't answer: ${reason}`);
        throw unavailable(reason);
      }
    }
  }
}

function codeOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

function detailOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'detail' in error
    ? String((error as { detail: unknown }).detail)
    : undefined;
}
