import { Logger, ServiceUnavailableException } from '@nestjs/common';

import {
  createLoculusHttpClient,
  fetchFailure,
  LoculusApi,
  type ServiceTokens,
} from '@archeion/core';

/** A package kept in the store. */
export interface StoredPackage {
  fileId: string;
}

/**
 * Where packages' bytes are kept: the organization's own files in Loculus
 * (`LoculusPackageStore`). Called outside the transaction that records the
 * version; a store that doesn't answer is a 503.
 */
export abstract class PackageStore {
  /** Keeps the zip and returns its file. */
  abstract put(
    organizationId: string,
    fileName: string,
    zip: Uint8Array,
    sha256: string,
  ): Promise<StoredPackage>;

  /** A signed download of it. */
  abstract download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }>;

  /** Deletes it; one already gone is fine. */
  abstract remove(organizationId: string, fileId: string): Promise<void>;

  /** Its bytes (rendering and composing read packages). */
  abstract get(organizationId: string, fileId: string): Promise<Uint8Array>;
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(
    `Packages can't be stored right now (${reason}). Try again in a moment.`,
  );

/** Without `LOCULUS_URL`: every call is a 503. */
export class UnconfiguredPackageStore extends PackageStore {
  put(): Promise<StoredPackage> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  download(): Promise<{ url: string; expiresAt: string }> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  remove(): Promise<void> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
  get(): Promise<Uint8Array> {
    return Promise.reject(unavailable('LOCULUS_URL is not set'));
  }
}

interface Answer<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * `PackageStore` over Loculus's organization files, with Archeion's own
 * token (`files:manage`): declared, uploaded to the signed URL (Loculus's
 * storage checks size, type and SHA-256), then completed. A refused token is
 * renewed once; reads and deletes are retried once on a network error.
 */
export class LoculusPackageStore extends PackageStore {
  private readonly logger = new Logger(LoculusPackageStore.name);
  private readonly client: ReturnType<typeof createLoculusHttpClient>;

  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    timeoutMs = 5000,
    private readonly uploadTimeoutMs = 60_000,
  ) {
    super();
    this.client = createLoculusHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async put(
    organizationId: string,
    fileName: string,
    zip: Uint8Array,
    sha256: string,
  ): Promise<StoredPackage> {
    const declared = this.ok(
      await this.call(
        () =>
          LoculusApi.createOrganizationFile({
            client: this.client,
            path: { organizationId },
            body: {
              fileName,
              contentType: 'application/zip',
              sizeBytes: zip.byteLength,
              sha256,
            },
          }),
        false,
      ),
    );
    const fileId = declared.file.id;
    let uploaded: Response;
    try {
      uploaded = await fetch(declared.upload.url, {
        method: declared.upload.method,
        headers: declared.upload.headers,
        body: new Blob([zip as Uint8Array<ArrayBuffer>]),
        signal: AbortSignal.timeout(this.uploadTimeoutMs),
      });
    } catch (error) {
      throw unavailable(`the storage didn't answer: ${fetchFailure(error)}`);
    }
    if (!uploaded.ok) {
      this.logger.warn(`The storage answered ${uploaded.status}`);
      throw unavailable(`the storage answered ${uploaded.status}`);
    }
    const completed = await this.call(() =>
      LoculusApi.completeOrganizationFile({
        client: this.client,
        path: { organizationId, fileId },
      }),
    );
    if (this.ok(completed).status !== 'available') {
      throw unavailable("Loculus didn't keep the upload");
    }
    return { fileId };
  }

  async download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const answer = this.ok(
      await this.call(() =>
        LoculusApi.getOrganizationFileDownload({
          client: this.client,
          path: { organizationId, fileId },
        }),
      ),
    );
    return { url: answer.url, expiresAt: answer.expiresAt };
  }

  async get(organizationId: string, fileId: string): Promise<Uint8Array> {
    const { url } = await this.download(organizationId, fileId);
    let answer: Response;
    try {
      answer = await fetch(url, {
        signal: AbortSignal.timeout(this.uploadTimeoutMs),
      });
    } catch (error) {
      throw unavailable(`the storage didn't answer: ${fetchFailure(error)}`);
    }
    if (!answer.ok) {
      this.logger.warn(`The storage answered ${answer.status}`);
      throw unavailable(`the storage answered ${answer.status}`);
    }
    return new Uint8Array(await answer.arrayBuffer());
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
