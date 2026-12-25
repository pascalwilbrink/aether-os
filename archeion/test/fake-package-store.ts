import { ServiceUnavailableException } from '@nestjs/common';

import {
  unzipPackage,
  PackageStore,
  type StoredPackage,
} from '@archeion/packages';

/** Loculus as a map: what was put, what was removed, and `down` to refuse. */
export class FakePackageStore extends PackageStore {
  readonly files = new Map<
    string,
    {
      organizationId: string;
      fileName: string;
      zip: Uint8Array;
      sha256: string;
    }
  >();
  readonly removed: string[] = [];
  down = false;
  private next = 0;

  put(
    organizationId: string,
    fileName: string,
    zip: Uint8Array,
    sha256: string,
  ): Promise<StoredPackage> {
    if (this.down) return Promise.reject(this.unavailable());
    this.next += 1;
    const fileId = `00000000-0000-4000-8000-${String(this.next).padStart(12, '0')}`;
    this.files.set(fileId, { organizationId, fileName, zip, sha256 });
    return Promise.resolve({ fileId });
  }

  download(
    organizationId: string,
    fileId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    if (this.down) return Promise.reject(this.unavailable());
    const file = this.files.get(fileId);
    if (!file || file.organizationId !== organizationId) {
      return Promise.reject(new Error(`No file ${fileId}`));
    }
    return Promise.resolve({
      url: `https://storage.invalid/${fileId}?signature=test`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
  }

  get(organizationId: string, fileId: string): Promise<Uint8Array> {
    if (this.down) return Promise.reject(this.unavailable());
    const file = this.files.get(fileId);
    if (!file || file.organizationId !== organizationId) {
      return Promise.reject(new Error(`No file ${fileId}`));
    }
    return Promise.resolve(file.zip);
  }

  remove(_organizationId: string, fileId: string): Promise<void> {
    if (this.down) return Promise.reject(this.unavailable());
    this.files.delete(fileId);
    this.removed.push(fileId);
    return Promise.resolve();
  }

  /** The files of a package that was put. */
  contents(fileId: string): Map<string, string> {
    const file = this.files.get(fileId);
    if (!file) throw new Error(`No file ${fileId}`);
    return new Map(
      [...unzipPackage(file.zip)].map(([path, bytes]) => [
        path,
        new TextDecoder().decode(bytes),
      ]),
    );
  }

  private unavailable() {
    return new ServiceUnavailableException('Loculus is down (test).');
  }
}
