import { createReadStream } from 'node:fs';

import { Logger } from '@nestjs/common';
import { request } from 'undici';

import type { ServiceTokens } from '../auth/service-tokens.js';
import { fetchFailure } from '../net/fetch-failure.js';

/** A file to keep among the organization's own files. */
export interface OrganizationFileToUpload {
  fileName: string;
  contentType: string;
  /** Where its bytes are on disk. */
  path: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Loculus can't be reached, or refused for a reason that may pass
 * (`retryable`); otherwise the file can't be kept at all (`too-large`).
 */
export class OrganizationFilesError extends Error {
  constructor(
    message: string,
    readonly reason: 'not-configured' | 'unavailable' | 'too-large' | 'refused',
  ) {
    super(message);
    this.name = 'OrganizationFilesError';
  }

  get retryable(): boolean {
    return this.reason === 'unavailable';
  }
}

/**
 * An organization's own files in Loculus (`/v1/organizations/{id}/files`,
 * `docs/files.md`), with the service's own token (`files:manage`): what an
 * export's parts are kept in.
 */
export abstract class OrganizationFiles {
  abstract readonly configured: boolean;

  /** Declares, uploads and completes a file; its ID. */
  abstract upload(
    organizationId: string,
    file: OrganizationFileToUpload,
  ): Promise<string>;

  /** A signed download, with when it stops working. */
  abstract download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }>;

  /** Deletes a file; one gone already is fine. */
  abstract remove(organizationId: string, fileId: string): Promise<void>;
}

/** Without `LOCULUS_URL`: nothing can be kept. */
export class UnconfiguredOrganizationFiles extends OrganizationFiles {
  readonly configured = false;
  private fail(): Promise<never> {
    return Promise.reject(
      new OrganizationFilesError('LOCULUS_URL is not set', 'not-configured'),
    );
  }
  upload(): Promise<string> {
    return this.fail();
  }
  download(): Promise<{ url: string; expiresAt: string }> {
    return this.fail();
  }
  remove(): Promise<void> {
    return this.fail();
  }
}

interface Answer {
  status: number;
  body: unknown;
}

/**
 * `OrganizationFiles` over Loculus's API: a refused token renewed once, a
 * request that got no answer tried once more; the bytes go straight to the
 * storage's signed `PUT`, streamed from disk.
 */
export class LoculusOrganizationFiles extends OrganizationFiles {
  readonly configured = true;
  private readonly logger = new Logger(LoculusOrganizationFiles.name);

  constructor(
    private readonly baseUrl: string,
    private readonly tokens: ServiceTokens,
    private readonly timeoutMs = 10_000,
    private readonly uploadTimeoutMs = 30 * 60_000,
  ) {
    super();
  }

  async upload(
    organizationId: string,
    file: OrganizationFileToUpload,
  ): Promise<string> {
    const declared = await this.call(
      'POST',
      `/v1/organizations/${organizationId}/files`,
      {
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      },
      false,
    );
    if (declared.status === 409 && codeOf(declared.body) === 'FILE_TOO_LARGE') {
      throw new OrganizationFilesError(
        `Loculus won't keep a file of ${file.sizeBytes} bytes`,
        'too-large',
      );
    }
    const created = this.ok(declared) as {
      file: { id: string };
      upload: { url: string; headers: Record<string, string> };
    };
    let put: Awaited<ReturnType<typeof request>>;
    try {
      put = await request(created.upload.url, {
        method: 'PUT',
        headers: {
          ...created.upload.headers,
          'content-length': String(file.sizeBytes),
        },
        body: createReadStream(file.path),
        bodyTimeout: this.uploadTimeoutMs,
        headersTimeout: this.uploadTimeoutMs,
      });
      await put.body.dump();
    } catch (error) {
      throw new OrganizationFilesError(
        `The storage didn't take the upload: ${fetchFailure(error)}`,
        'unavailable',
      );
    }
    if (put.statusCode >= 300) {
      throw new OrganizationFilesError(
        `The storage answered ${put.statusCode} to the upload`,
        'unavailable',
      );
    }
    const fileId = created.file.id;
    this.ok(
      await this.call(
        'POST',
        `/v1/organizations/${organizationId}/files/${fileId}/complete`,
      ),
    );
    return fileId;
  }

  async download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.ok(
      await this.call(
        'GET',
        `/v1/organizations/${organizationId}/files/${fileId}/download`,
      ),
    ) as { url: string; expiresAt: string };
  }

  async remove(organizationId: string, fileId: string): Promise<void> {
    const answer = await this.call(
      'DELETE',
      `/v1/organizations/${organizationId}/files/${fileId}`,
    );
    if (answer.status !== 404) this.ok(answer);
  }

  private ok(answer: Answer): unknown {
    if (answer.status >= 200 && answer.status < 300) return answer.body;
    this.logger.warn(`Loculus answered ${answer.status}`);
    throw new OrganizationFilesError(
      `Loculus answered ${answer.status}`,
      answer.status >= 500 || answer.status === 429 ? 'unavailable' : 'refused',
    );
  }

  private async call(
    method: string,
    path: string,
    body?: unknown,
    retry = true,
  ): Promise<Answer> {
    let refreshed = false;
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(new URL(path, this.baseUrl), {
          method,
          headers: {
            authorization: `Bearer ${await this.tokens.token()}`,
            ...(body === undefined
              ? {}
              : { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (retry && attempt < 2) continue;
        const reason = fetchFailure(error);
        this.logger.warn(`Loculus didn't answer: ${reason}`);
        throw new OrganizationFilesError(
          `Loculus didn't answer: ${reason}`,
          'unavailable',
        );
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        attempt--;
        this.tokens.invalidate();
        continue;
      }
      const text = await response.text();
      let parsed: unknown = undefined;
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        parsed = undefined;
      }
      return { status: response.status, body: parsed };
    }
  }
}

function codeOf(body: unknown): string | undefined {
  return typeof body === 'object' && body !== null && 'code' in body
    ? String((body as { code: unknown }).code)
    : undefined;
}
