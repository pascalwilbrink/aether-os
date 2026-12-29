import {
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Where LiveKit's egress writes rooms' recordings (docs/synaxis.md, Live
 * transcripts and rooms): a staging bucket, read once by the
 * `RoomRecorder` into Loculus and then emptied. Egress writes with its own
 * configuration; Synaxis only reads and deletes.
 */
export abstract class RoomRecordingStorage {
  abstract readonly available: boolean;
  /** A short-lived link to read one object. */
  abstract downloadUrl(key: string): Promise<string>;
  /** Deletes one object; one already gone is nothing. */
  abstract remove(key: string): Promise<void>;
}

export interface S3RoomRecordingOptions {
  bucket: string;
  endpoint?: string;
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

/** The staging bucket on S3 or an S3-compatible store (RustFS locally). */
export class S3RoomRecordingStorage extends RoomRecordingStorage {
  readonly available = true;
  private readonly client: S3Client;

  constructor(private readonly options: S3RoomRecordingOptions) {
    super();
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpoint,
      // Path-style for S3-compatible stores; AWS takes it too.
      forcePathStyle: Boolean(options.endpoint),
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            }
          : undefined,
    });
  }

  downloadUrl(key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
      { expiresIn: 900 },
    );
  }

  async remove(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.options.bucket, Key: key }),
    );
  }
}

/** No staging bucket: rooms aren't recorded. */
export class UnconfiguredRoomRecordingStorage extends RoomRecordingStorage {
  readonly available = false;
  downloadUrl(): Promise<string> {
    return Promise.reject(new Error('Room recordings are not configured'));
  }
  remove(): Promise<void> {
    return Promise.resolve();
  }
}
