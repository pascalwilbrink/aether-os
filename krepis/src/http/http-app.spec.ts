import 'reflect-metadata';

import {
  Body,
  Controller,
  Get,
  type INestApplication,
  NotFoundException,
  ServiceUnavailableException,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';

import { DomainError } from '../error/domain-error.js';
import { ProblemException } from './problem.exception.js';
import { InvalidCursorError } from '../pagination/cursor.js';
import { configureHttpApp } from './http-app.js';
import {
  assertIfMatch,
  Created,
  ETag,
  ifMatches,
  createZodDto,
  RateLimitedException,
  ZodSerializerDto,
} from './index.js';

// Shaped like the schemas @hey-api/openapi-ts generates from a spec.
const zCreateWidget = z.object({
  name: z.string().min(1),
  colour: z.enum(['red', 'blue']),
  size: z.int().gte(1),
  tags: z.array(z.object({ label: z.string() })),
});
const zWidgetPath = z.object({ widgetId: z.uuid() });
const zWidgetQuery = z.object({
  limit: z.int().gte(1).lte(100).optional().default(50),
  archived: z.boolean().optional(),
  id: z.array(z.string()).optional(),
});
const zWidget = z.object({ id: z.string(), name: z.string() });
const zThingsQuery = z.object({
  limit: z.int().gte(1).lte(100).optional().default(50),
  cursor: z.string().min(1).max(1024).optional(),
});

class CreateWidget extends createZodDto(zCreateWidget) {}
class WidgetPath extends createZodDto(zWidgetPath) {}
class WidgetQuery extends createZodDto(zWidgetQuery) {}
class Widget extends createZodDto(zWidget) {}
class ThingsQuery extends createZodDto(zThingsQuery) {}

@Controller('widgets')
class WidgetsController {
  @Post()
  create(@Body() body: CreateWidget) {
    return body;
  }

  @Get()
  list(@Query() query: WidgetQuery) {
    return query;
  }

  @Get(':widgetId')
  @ZodSerializerDto(Widget)
  find(@Param() params: WidgetPath) {
    return { id: params.widgetId, name: 'w', internalSecret: 's3cret' };
  }

  @Get(':widgetId/broken')
  @ZodSerializerDto(Widget)
  broken() {
    return { id: 1 };
  }
}

class ThingArchivedError extends DomainError {
  constructor() {
    super('Thing t-1 is archived.', 'THING_ARCHIVED');
  }
}

@Controller('things')
class ThingsController {
  @Get()
  list(@Query() query: ThingsQuery) {
    if (query.cursor === 'bad') {
      throw new InvalidCursorError();
    }
    return { items: [], nextCursor: null, limit: query.limit };
  }

  @Get('archived')
  archived() {
    throw new ThingArchivedError();
  }

  @Get('spent')
  spent() {
    throw new ProblemException(402, 'BUDGET_EXHAUSTED', 'The budget ran out.', {
      budget: { scope: 'project' },
      status: 999,
    });
  }

  @Get('missing')
  missing() {
    throw new NotFoundException('Thing t-2 not found');
  }

  @Get('broken')
  broken() {
    throw new Error('SELECT * FROM secrets failed');
  }

  @Get('unavailable')
  unavailable() {
    throw new ServiceUnavailableException(
      'Polis can not be reached. Try again.',
    );
  }
}

@Controller('gadgets')
class GadgetsController {
  @Post()
  @Created()
  create() {
    return { id: '0193a1b2-0000-7000-8000-000000000001', name: 'g' };
  }

  @Post(':gadgetId/versions')
  @Created('version')
  createVersion() {
    return { gadgetId: 'g', version: 3 };
  }

  @Post('elsewhere')
  @Created((body) => `/v1/widgets/${String(body.id)}`)
  createElsewhere() {
    return { id: 'w-9' };
  }

  @Post('nameless')
  @Created()
  nameless() {
    return { name: 'no id' };
  }

  @Post('again')
  @Created()
  again(@Res({ passthrough: true }) response: Response) {
    response.status(200);
    return { id: 'a-1' };
  }

  @Post('plain')
  plain() {
    return { id: 'p-1' };
  }

  @Get('versioned')
  @ETag()
  versioned() {
    return { id: 'v-1', version: 4 };
  }

  @Get('draft')
  @ETag('revision')
  draft() {
    return { id: 'd-1', version: 2, revision: 7 };
  }

  @Post('versioned/change')
  @ETag()
  change() {
    assertIfMatch(4, 'Gadget v-1');
    return { id: 'v-1', version: 5 };
  }

  @Get('limited')
  limited() {
    throw new RateLimitedException(42, 'Slow down.');
  }

  @Get('unavailable-for-a-minute')
  unavailableForAMinute() {
    throw new ProblemException(
      503,
      'UNAVAILABLE',
      'Down for a minute.',
      {},
      {
        retryAfterSeconds: 60,
      },
    );
  }
}

@Controller('health')
class HealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

describe('configureHttpApp', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        ThingsController,
        WidgetsController,
        GadgetsController,
        HealthController,
      ],
    }).compile();
    app = configureHttpApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('serves endpoints under /v1, and health checks without it', async () => {
    await http().get('/v1/things').expect(200);
    await http().get('/health').expect(200);

    // Outside the prefix, Nest leaves unknown paths to Express's own 404.
    await http().get('/things').expect(404);

    const res = await http().get('/v1/nothing').expect(404);
    expect(res.body).toMatchObject({
      code: 'NOT_FOUND',
      instance: '/v1/nothing',
    });
  });

  it('defaults and validates pagination', async () => {
    const res = await http().get('/v1/things').expect(200);
    expect(res.body.limit).toBe(50);

    await http().get('/v1/things?limit=0').expect(400);
    await http().get('/v1/things?limit=101').expect(400);
    await http().get('/v1/things?offset=1').expect(400);
  });

  it('turns domain errors into 409 problem details', async () => {
    const res = await http()
      .get('/v1/things/archived?x=1')
      .set(
        'traceparent',
        '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
      )
      .expect(409)
      .expect('Content-Type', /application\/problem\+json/);

    expect(res.body).toEqual({
      type: 'urn:aether-os:problem:thing-archived',
      title: 'Thing archived',
      status: 409,
      detail: 'Thing t-1 is archived.',
      instance: '/v1/things/archived',
      code: 'THING_ARCHIVED',
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      errors: [],
    });
  });

  it('maps a ProblemException with its extension members', async () => {
    const res = await http().get('/v1/things/spent').expect(402);
    expect(res.body).toMatchObject({
      type: 'urn:aether-os:problem:budget-exhausted',
      status: 402,
      detail: 'The budget ran out.',
      code: 'BUDGET_EXHAUSTED',
      budget: { scope: 'project' },
    });
  });

  it('maps an invalid cursor to 400 INVALID_CURSOR', async () => {
    const res = await http().get('/v1/things?cursor=bad').expect(400);

    expect(res.body).toMatchObject({
      code: 'INVALID_CURSOR',
      type: 'urn:aether-os:problem:invalid-cursor',
    });
  });

  it('keeps the message of Nest HTTP exceptions', async () => {
    const res = await http().get('/v1/things/missing').expect(404);

    expect(res.body).toMatchObject({
      code: 'NOT_FOUND',
      title: 'Resource not found',
      detail: 'Thing t-2 not found',
    });
  });

  it('hides internals of unexpected errors', async () => {
    const res = await http().get('/v1/things/broken').expect(500);

    expect(res.body).toMatchObject({
      code: 'INTERNAL',
      detail: 'An unexpected error occurred.',
    });
    expect(JSON.stringify(res.body)).not.toContain('secrets');
  });

  it('keeps the message of a 503, which is written to be shown', async () => {
    const res = await http().get('/v1/things/unavailable').expect(503);

    expect(res.body).toMatchObject({
      code: 'UNAVAILABLE',
      detail: 'Polis can not be reached. Try again.',
    });
  });

  it("sends Retry-After with a 503: the default, or the error's own", async () => {
    const plain = await http().get('/v1/things/unavailable').expect(503);
    expect(plain.headers['retry-after']).toBe('5');

    const own = await http()
      .get('/v1/gadgets/unavailable-for-a-minute')
      .expect(503);
    expect(own.headers['retry-after']).toBe('60');
  });

  it('answers a RateLimitedException with 429 and Retry-After', async () => {
    const res = await http().get('/v1/gadgets/limited').expect(429);

    expect(res.headers['retry-after']).toBe('42');
    expect(res.body).toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      detail: 'Slow down.',
    });
  });

  it('sends no Retry-After with other errors', async () => {
    const res = await http().get('/v1/things/spent').expect(402);
    expect(res.headers['retry-after']).toBeUndefined();
  });

  describe('@Created', () => {
    it("answers 201 with the created resource's Location", async () => {
      const res = await http().post('/v1/gadgets?x=1').expect(201);
      expect(res.headers.location).toBe(
        '/v1/gadgets/0193a1b2-0000-7000-8000-000000000001',
      );

      const trailing = await http().post('/v1/gadgets/').expect(201);
      expect(trailing.headers.location).toBe(
        '/v1/gadgets/0193a1b2-0000-7000-8000-000000000001',
      );
    });

    it('takes another field, or a function', async () => {
      const version = await http().post('/v1/gadgets/g/versions').expect(201);
      expect(version.headers.location).toBe('/v1/gadgets/g/versions/3');

      const elsewhere = await http().post('/v1/gadgets/elsewhere').expect(201);
      expect(elsewhere.headers.location).toBe('/v1/widgets/w-9');
    });

    it('sends no Location without the field, for a 200, or without @Created', async () => {
      const nameless = await http().post('/v1/gadgets/nameless').expect(201);
      expect(nameless.headers.location).toBeUndefined();

      const again = await http().post('/v1/gadgets/again').expect(200);
      expect(again.headers.location).toBeUndefined();

      const plain = await http().post('/v1/gadgets/plain').expect(201);
      expect(plain.headers.location).toBeUndefined();
    });
  });

  describe('@ETag and If-Match', () => {
    it('answers ETag from the version, or the field named', async () => {
      const versioned = await http().get('/v1/gadgets/versioned').expect(200);
      expect(versioned.headers.etag).toBe('"4"');

      const draft = await http().get('/v1/gadgets/draft').expect(200);
      expect(draft.headers.etag).toBe('"7"');

      const plain = await http().post('/v1/gadgets/plain').expect(201);
      expect(plain.headers.etag).toBeUndefined();
    });

    it('lets a change through without If-Match or with the current version', async () => {
      await http().post('/v1/gadgets/versioned/change').expect(201);
      const res = await http()
        .post('/v1/gadgets/versioned/change')
        .set('If-Match', '"4"')
        .expect(201);
      expect(res.headers.etag).toBe('"5"');
      await http()
        .post('/v1/gadgets/versioned/change')
        .set('If-Match', 'W/"3", W/"4"')
        .expect(201);
      await http()
        .post('/v1/gadgets/versioned/change')
        .set('If-Match', '*')
        .expect(201);
    });

    it('refuses a stale If-Match with 412 VERSION_MISMATCH', async () => {
      const res = await http()
        .post('/v1/gadgets/versioned/change')
        .set('If-Match', '"3"')
        .expect(412)
        .expect('Content-Type', /application\/problem\+json/);
      expect(res.body.code).toBe('VERSION_MISMATCH');
      expect(res.body.detail).toContain('version 4');
      expect(res.headers.etag).toBeUndefined();
    });

    it('parses entity tags strictly', () => {
      expect(ifMatches('"4"', 4)).toBe(true);
      expect(ifMatches('4', 4)).toBe(true);
      expect(ifMatches('W/"4"', '4')).toBe(true);
      expect(ifMatches('"3", "4"', 4)).toBe(true);
      expect(ifMatches('*', 9)).toBe(true);
      expect(ifMatches('"40"', 4)).toBe(false);
      expect(ifMatches('"4', 4)).toBe(false);
      expect(ifMatches('', 4)).toBe(false);
    });

    it('passes outside a request', () => {
      expect(() => assertIfMatch(1)).not.toThrow();
    });
  });

  it('answers a malformed JSON body with 400 problem details', async () => {
    const res = await http()
      .post('/v1/widgets')
      .set('Content-Type', 'application/json')
      .send('{"name":')
      .expect(400)
      .expect('Content-Type', /application\/problem\+json/);

    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('ignores a malformed traceparent', async () => {
    const res = await http()
      .get('/v1/things/missing')
      .set('traceparent', 'nonsense')
      .expect(404);

    expect(res.body.traceId).toBeNull();
  });

  describe('Zod DTOs', () => {
    const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

    it('parses a valid body', async () => {
      const body = {
        name: 'w',
        colour: 'red',
        size: 2,
        tags: [{ label: 'a' }],
      };
      const res = await http().post('/v1/widgets').send(body).expect(201);

      expect(res.body).toEqual(body);
    });

    it('reports invalid, missing and unknown fields with JSON Pointers', async () => {
      const res = await http()
        .post('/v1/widgets')
        .send({ size: 0, tags: [{ label: 'a', colour: 'red' }], extra: 1 })
        .expect(400);

      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ pointer: '/name', code: 'REQUIRED' }),
          expect.objectContaining({ pointer: '/size', code: 'INVALID' }),
          // Zod reports a missing enum value as invalid_value, not invalid_type.
          expect.objectContaining({ pointer: '/colour', code: 'REQUIRED' }),
        ]),
      );
      expect(res.body.errors).toHaveLength(3);

      const unknown = await http()
        .post('/v1/widgets')
        .send({
          name: 'w',
          colour: 'blue',
          size: 1,
          tags: [{ label: 'a', colour: 'red' }],
          extra: 1,
        })
        .expect(400);
      expect(unknown.body.errors).toEqual([
        expect.objectContaining({
          pointer: '/tags/0/colour',
          code: 'UNKNOWN_FIELD',
        }),
        expect.objectContaining({ pointer: '/extra', code: 'UNKNOWN_FIELD' }),
      ]);
    });

    it('coerces and validates query parameters', async () => {
      const res = await http()
        .get('/v1/widgets?limit=5&archived=true')
        .expect(200);
      expect(res.body).toEqual({ limit: 5, archived: true });

      // A repeated parameter, given once or more.
      const one = await http().get('/v1/widgets?id=a').expect(200);
      expect(one.body).toEqual({ limit: 50, id: ['a'] });
      const two = await http().get('/v1/widgets?id=a&id=b').expect(200);
      expect(two.body).toEqual({ limit: 50, id: ['a', 'b'] });

      const defaults = await http().get('/v1/widgets').expect(200);
      expect(defaults.body).toEqual({ limit: 50 });

      const bad = await http()
        .get('/v1/widgets?limit=abc&offset=1')
        .expect(400);
      expect(bad.body.errors).toEqual([
        expect.objectContaining({
          pointer: null,
          parameter: 'limit',
          code: 'INVALID',
        }),
      ]);

      const unknown = await http().get('/v1/widgets?offset=1').expect(400);
      expect(unknown.body.errors).toEqual([
        expect.objectContaining({ parameter: 'offset', code: 'UNKNOWN_FIELD' }),
      ]);
    });

    it('rejects path parameters that are not UUIDs', async () => {
      const res = await http().get('/v1/widgets/not-a-uuid').expect(400);

      expect(res.body.errors).toEqual([
        expect.objectContaining({ parameter: 'widgetId', code: 'INVALID' }),
      ]);
    });

    it('strips responses to their schema', async () => {
      const res = await http().get(`/v1/widgets/${id}`).expect(200);

      expect(res.body).toEqual({ id, name: 'w' });
    });

    it('turns a response that breaks its schema into a 500', async () => {
      const res = await http().get(`/v1/widgets/${id}/broken`).expect(500);

      expect(res.body.code).toBe('INTERNAL');
    });
  });
});
