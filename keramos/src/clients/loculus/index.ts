import { CommandFailedError } from '../../errors.js';
import { answer, fromProblem } from '../problem.js';
import { createClient } from './generated/client/index.js';
import { completeFile, createFile } from './generated/sdk.gen.js';
import type {
  CreateFileRequest,
  CreatedFileResponse,
  FileResponse,
  FileUpload,
} from './generated/types.gen.js';

/**
 * Loculus's HTTP API, generated from ../contracts/loculus.openapi.yaml
 * (`pnpm generate:api`, never edited by hand): a project's files, uploaded
 * with a signed URL. Every call takes the organization's token; the upload
 * itself goes straight to the storage, with no token.
 */
export type StoredFile = FileResponse;
export type NewFile = CreateFileRequest;
export type DeclaredFile = CreatedFileResponse;

export interface Loculus {
  /** Declares a file (its size and SHA-256), with where to upload it. */
  createFile(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewFile,
  ): Promise<DeclaredFile>;
  /** Sends the bytes to the signed URL, with the headers it was signed with. */
  upload(upload: FileUpload, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Loculus checks the object against the declaration: the file is available. */
  completeFile(
    token: string,
    organizationId: string,
    projectId: string,
    fileId: string,
  ): Promise<StoredFile>;
}

export class HttpLoculus implements Loculus {
  constructor(private readonly url: string) {}

  private client(token: string) {
    return createClient({ baseUrl: this.url, auth: token });
  }

  createFile(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewFile,
  ) {
    return answer('Loculus', this.url, () =>
      createFile({
        client: this.client(token),
        path: { organizationId, projectId },
        body: request,
      }),
    );
  }

  async upload(
    upload: FileUpload,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<void> {
    let response: Response;
    try {
      response = await fetch(upload.url, {
        method: upload.method,
        headers: upload.headers,
        body: bytes,
      });
    } catch {
      throw new CommandFailedError(
        `The file storage can't be reached at ${new URL(upload.url).origin}.`,
        'Loculus signs uploads for its storage: it must be reachable from here too.',
      );
    }
    if (!response.ok)
      throw fromProblem('The file storage', response.status, undefined);
  }

  completeFile(
    token: string,
    organizationId: string,
    projectId: string,
    fileId: string,
  ) {
    return answer('Loculus', this.url, () =>
      completeFile({
        client: this.client(token),
        path: { organizationId, projectId, fileId },
      }),
    );
  }
}
