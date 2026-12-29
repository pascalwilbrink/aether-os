import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { RoomRecordingStorage } from '@synaxis/media';

/** The staging bucket, in memory, served over HTTP on a local port. */
export class FakeRoomRecordingStorage extends RoomRecordingStorage {
  available = true;
  objects = new Map<string, Buffer>();
  removed: string[] = [];
  private server: http.Server | undefined;
  private base: string | undefined;

  async downloadUrl(key: string): Promise<string> {
    if (!this.base) {
      this.server = http.createServer((req, res) => {
        const body = this.objects.get(
          decodeURIComponent((req.url ?? '/').slice(1)),
        );
        res.writeHead(body ? 200 : 404).end(body ?? '');
      });
      await new Promise<void>((resolve) =>
        this.server!.listen(0, '127.0.0.1', resolve),
      );
      this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    }
    return `${this.base}/${encodeURIComponent(key)}`;
  }

  remove(key: string): Promise<void> {
    this.removed.push(key);
    this.objects.delete(key);
    return Promise.resolve();
  }

  close(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this.base = undefined;
    return server
      ? new Promise((resolve) => server.close(() => resolve()))
      : Promise.resolve();
  }
}
