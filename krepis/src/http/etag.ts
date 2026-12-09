import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  PreconditionFailedException,
  SetMetadata,
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';

import { currentRequestContext } from '../auth/request-context.js';

/**
 * Optimistic concurrency (`../docs/api.md`): a resource people change in
 * place has a `version`, counted up by every change. Its reads answer
 * `ETag: "<version>"` (`@ETag()` on the handler), and its changes accept
 * `If-Match` with the version as read: the service checks it once it holds
 * the resource's row lock (`assertIfMatch`), and a mismatch is
 * `412 VERSION_MISMATCH`. `If-Match` is optional: without it nothing is
 * checked.
 */

const ETAG_FIELD = 'krepis:etag-field';

/**
 * Marks a handler whose response is one resource: it answers
 * `ETag: "<body[field]>"`, `version` unless named (`@ETag('revision')` for
 * a draft whose `version` is its number). No `ETag` when the field is
 * missing or the answer isn't `2xx`.
 */
export function ETag(field = 'version') {
  return SetMetadata(ETAG_FIELD, field);
}

/** The entity tag of a version: `"3"`. */
export function etagOf(version: number | string): string {
  return `"${version}"`;
}

/**
 * Whether an `If-Match` header matches the resource at `version`: `*`, or
 * one of its comma-separated entity tags (`"3"`, weak `W/"3"`, or a bare
 * `3`, which clients send by hand) naming it. Anything else matches no
 * version.
 */
export function ifMatches(header: string, version: number | string): boolean {
  const wanted = String(version);
  return header.split(',').some((part) => {
    const tag = part.trim();
    if (tag === '*') {
      return true;
    }
    const match = /^(?:W\/)?"([^"]*)"$|^([^"\s,]+)$/.exec(tag);
    return match !== null && (match[1] ?? match[2]) === wanted;
  });
}

/**
 * Refuses a change whose `If-Match` (the current request's, kept by
 * `configureHttpApp`) doesn't match the resource's `version` as it is now:
 * `412 VERSION_MISMATCH`. Call it with the row locked, before changing
 * anything, and only for the resource the request names (a cascade to
 * others isn't checked). Outside a request, or without the header, it
 * passes.
 */
export function assertIfMatch(
  version: number | string,
  what = 'The resource',
): void {
  const header = currentRequestContext()?.ifMatch;
  if (header !== undefined && !ifMatches(header, version)) {
    throw new PreconditionFailedException(
      `${what} is at version ${version}; read it again and retry.`,
    );
  }
}

/** The `If-Match` header of a request, joined if it was sent more than once. */
export function ifMatchOf(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const value = headers['if-match'];
  return Array.isArray(value) ? value.join(', ') : value;
}

/** Sets `ETag` for handlers marked `@ETag`; `configureHttpApp` installs it. */
@Injectable()
export class ETagInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const field = this.reflector.get<string | undefined>(
      ETAG_FIELD,
      context.getHandler(),
    );
    if (!field || context.getType() !== 'http') {
      return next.handle();
    }
    const response = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(
      map((body: unknown) => {
        if (
          body &&
          typeof body === 'object' &&
          !response.headersSent &&
          response.statusCode < 300
        ) {
          const value = (body as Record<string, unknown>)[field];
          if (typeof value === 'number' || typeof value === 'string') {
            response.setHeader('ETag', etagOf(value));
          }
        }
        return body;
      }),
    );
  }
}
