import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CommandFailedError } from '../errors.js';

/** Where the browser comes back to, on 127.0.0.1 (RFC 8252, 7.3). */
export interface Loopback {
  /** `http://127.0.0.1:<port>/callback`. */
  readonly redirectUri: string;
  /** The callback's full URL, once the browser has come back with the right state. */
  callback(timeoutMs: number): Promise<URL>;
  close(): Promise<void>;
}

const PAGE = (title: string, text: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>` +
  '<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#222}</style>' +
  `</head><body><h1>${title}</h1><p>${text}</p></body></html>`;

/**
 * Listens on 127.0.0.1 on a port the system picks, for one sign-in. Only
 * `/callback` with the expected `state` ends it: anything else on the port
 * (a browser's favicon request, another page) gets a 404 and changes nothing.
 */
export async function listenOnLoopback(
  expectedState: () => string,
): Promise<Loopback> {
  let settle: ((url: URL) => void) | undefined;
  const arrived = new Promise<URL>((resolve) => (settle = resolve));

  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (
      request.method !== 'GET' ||
      url.pathname !== '/callback' ||
      url.searchParams.get('state') !== expectedState()
    ) {
      response
        .writeHead(404, { 'content-type': 'text/plain' })
        .end('Not found');
      return;
    }
    const failed = url.searchParams.get('error');
    response
      .writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      })
      .end(
        failed
          ? PAGE(
              'Not signed in',
              'Pistis refused the sign-in. Go back to the terminal to see why.',
            )
          : PAGE(
              'Signed in to Keramos',
              'You can close this tab and go back to the terminal.',
            ),
      );
    settle?.(new URL(`${redirectUri}${url.search}`));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  return {
    redirectUri,
    callback(timeoutMs) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new CommandFailedError(
                'Gave up waiting for the browser to come back from Pistis.',
                'Run `keramos account login` again.',
              ),
            ),
          timeoutMs,
        );
      });
      return Promise.race([arrived, timeout]).finally(() =>
        clearTimeout(timer),
      );
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
