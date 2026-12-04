import {
  applyDecorators,
  type CallHandler,
  type ExecutionContext,
  HttpCode,
  HttpStatus,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';

const CREATED_LOCATION = 'krepis:created-location';

/**
 * Where the created resource is, from the response body and the request's
 * path (without its query): a path, or undefined for no `Location`.
 */
export type LocationOf = (
  body: Record<string, unknown>,
  requestPath: string,
) => string | undefined;

/**
 * Marks a handler that creates a resource (`../docs/api.md`): it answers
 * `201` with `Location`, the created resource's URL. By default that's the
 * request's path followed by the body's `id`, as for `POST` on a
 * collection (`POST /v1/…/agents` → `/v1/…/agents/<id>`). Give another
 * field of the body for resources found by it (`@Created('version')`), or
 * a function for a resource that lives elsewhere. No `Location` when the
 * field is missing or the function answers undefined, or when the handler
 * set another status itself (`200` for a create it had already done).
 */
export function Created(location: string | LocationOf = 'id') {
  const locationOf: LocationOf =
    typeof location === 'function'
      ? location
      : (body, path) => {
          const value = body[location];
          return typeof value === 'string' || typeof value === 'number'
            ? `${path}/${encodeURIComponent(String(value))}`
            : undefined;
        };
  return applyDecorators(
    HttpCode(HttpStatus.CREATED),
    SetMetadata(CREATED_LOCATION, locationOf),
  );
}

/**
 * Sets `Location` for handlers marked `@Created`; `configureHttpApp`
 * installs it.
 */
@Injectable()
export class LocationInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const locationOf = this.reflector.get<LocationOf | undefined>(
      CREATED_LOCATION,
      context.getHandler(),
    );
    if (!locationOf || context.getType() !== 'http') {
      return next.handle();
    }
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    return next.handle().pipe(
      map((body: unknown) => {
        // Handlers that answer 200 for a repeat (an `Idempotency-Key` seen
        // before) set the status themselves: only a 201 gets `Location`.
        if (
          body &&
          typeof body === 'object' &&
          response.statusCode === HttpStatus.CREATED &&
          !response.headersSent
        ) {
          const location = locationOf(
            body as Record<string, unknown>,
            requestPath(request),
          );
          if (location) {
            response.setHeader('Location', location);
          }
        }
        return body;
      }),
    );
  }
}

/** The request's path as the client sent it, without query or trailing slash. */
function requestPath(request: Request): string {
  const path = (request.originalUrl ?? request.url).split('?')[0];
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}
