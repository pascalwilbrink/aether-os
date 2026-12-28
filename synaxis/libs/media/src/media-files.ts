import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { Logger, ServiceUnavailableException } from '@nestjs/common';

import {
  createLoculusHttpClient,
  fetchFailure,
  LoculusApi,
  type ServiceTokens,
} from '@synaxis/core';

/** A file fetched to local disk, ready to be stored. */
export interface LocalFile {
  path: string;
  sizeBytes: number;
  sha256: string;
  /** Deletes it (and its folder). */
  dispose(): Promise<void>;
}

export interface FileToStore {
  fileName: string;
  contentType: string;
  file: LocalFile;
}

/** The file was larger than `MEETING_MEDIA_MAX_BYTES`. */
export class MediaTooLargeError extends Error {}

/**
 * Downloads a provider's link to a temporary file, hashing it as it comes,
 * refusing more than `maxBytes`. The link is never kept.
 */
export async function fetchToFile(
  url: string,
  maxBytes: number,
  timeoutMs = 30 * 60_000,
): Promise<LocalFile> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`The provider's link answered ${response.status}`);
  }
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > maxBytes) {
    await response.body.cancel();
    throw new MediaTooLargeError(`${length} bytes, more than ${maxBytes}`);
  }
  const folder = await mkdtemp(join(tmpdir(), 'synaxis-media-'));
  const path = join(folder, 'media');
  const hash = createHash('sha256');
  let size = 0;
  const dispose = () => rm(folder, { recursive: true, force: true });
  try {
    await pipeline(
      Readable.fromWeb(response.body as never),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > maxBytes) {
            callback(new MediaTooLargeError(`more than ${maxBytes} bytes`));
            return;
          }
          hash.update(chunk);
          callback(null, chunk);
        },
      }),
      createWriteStream(path),
    );
  } catch (error) {
    await dispose();
    throw error;
  }
  return { path, sizeBytes: size, sha256: hash.digest('hex'), dispose };
}

/** A file's bytes, read whole (transcripts and participant events, never media). */
export async function readLocal(file: LocalFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(file.path)) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** A local file from bytes in memory (a transcript Synaxis wrote). */
export async function localFileOf(bytes: Buffer): Promise<LocalFile> {
  const folder = await mkdtemp(join(tmpdir(), 'synaxis-media-'));
  const path = join(folder, 'media');
  await pipeline(Readable.from([bytes]), createWriteStream(path));
  return {
    path,
    sizeBytes: (await stat(path)).size,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    dispose: () => rm(folder, { recursive: true, force: true }),
  };
}

/**
 * Where recordings and transcripts are kept: the organization's own files
 * in Loculus (`LoculusMediaFiles`, Synaxis's token with `files:manage`).
 */
export abstract class MediaFiles {
  /** Declares, uploads and completes the file; its Loculus ID. */
  abstract store(organizationId: string, file: FileToStore): Promise<string>;
  abstract download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }>;
  /** Deletes the file; one already gone is fine. */
  abstract remove(organizationId: string, fileId: string): Promise<void>;
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(
    `Meetings' files can't be reached right now (${reason}). Try again in a moment.`,
  );

/** Without `LOCULUS_URL`: every call is a 503. */
export class UnconfiguredMediaFiles extends MediaFiles {
  store(): Promise<string> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  download(): Promise<{ url: string; expiresAt: string }> {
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

/** `MediaFiles` over Loculus's organization files. */
export class LoculusMediaFiles extends MediaFiles {
  private readonly logger = new Logger(LoculusMediaFiles.name);
  private readonly client: ReturnType<typeof createLoculusHttpClient>;

  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    timeoutMs = 10_000,
    private readonly uploadTimeoutMs = 30 * 60_000,
  ) {
    super();
    this.client = createLoculusHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async store(organizationId: string, request: FileToStore): Promise<string> {
    const declared = this.ok(
      await this.call(() =>
        LoculusApi.createOrganizationFile({
          client: this.client,
          path: { organizationId },
          body: {
            fileName: request.fileName,
            contentType: request.contentType,
            sizeBytes: request.file.sizeBytes,
            sha256: request.file.sha256,
          },
        }),
      ),
    );
    let uploaded: Response;
    try {
      uploaded = await fetch(declared.upload.url, {
        method: 'PUT',
        headers: declared.upload.headers,
        body: Readable.toWeb(createReadStream(request.file.path)) as never,
        duplex: 'half',
        signal: AbortSignal.timeout(this.uploadTimeoutMs),
      } as RequestInit);
    } catch (error) {
      throw unavailable(`the storage didn't answer: ${fetchFailure(error)}`);
    }
    if (!uploaded.ok) {
      throw unavailable(`the storage answered ${uploaded.status}`);
    }
    const completed = this.ok(
      await this.call(() =>
        LoculusApi.completeOrganizationFile({
          client: this.client,
          path: { organizationId, fileId: declared.file.id },
        }),
      ),
    );
    if (completed.status !== 'available') {
      throw unavailable('the upload was not complete');
    }
    return declared.file.id;
  }

  async download(organizationId: string, fileId: string) {
    return this.ok(
      await this.call(() =>
        LoculusApi.getOrganizationFileDownload({
          client: this.client,
          path: { organizationId, fileId },
        }),
      ),
    );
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
  ): Promise<Answer<T> & { response: Response }> {
    let refreshed = false;
    for (;;) {
      const answer = await request().catch((error: unknown): Answer<T> => ({
        error,
      }));
      const response = answer.response;
      if (!response) {
        const reason = fetchFailure(answer.error);
        this.logger.warn(`Loculus didn't answer: ${reason}`);
        throw unavailable(reason);
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      return { ...answer, response };
    }
  }
}
