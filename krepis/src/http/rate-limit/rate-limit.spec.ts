import 'reflect-metadata';

import {
  Controller,
  Get,
  type INestApplication,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AuthModule } from '../../auth/auth.module.js';
import { Authenticated, Public } from '../../auth/decorators.js';
import { TestTokens } from '../../testing/tokens.js';
import { configureHttpApp } from '../http-app.js';
import {
  parseRateLimitSettings,
  RateLimit,
  SkipRateLimit,
} from './rate-limit-rule.js';
import { MemoryRateLimitStore } from './rate-limit-store.js';
import { RateLimitModule } from './rate-limit.module.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER_ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e';

@Controller()
class ThingsController {
  @Get('things')
  @Authenticated()
  list() {
    return { ok: true };
  }

  @Post('things')
  @Authenticated()
  @RateLimit(
    { name: 'things.create', limit: 2, windowSeconds: 60, per: 'principal' },
    {
      name: 'things.create.org',
      limit: 3,
      windowSeconds: 60,
      per: 'organization',
    },
  )
  create() {
    return { created: true };
  }

  @Post('hooks')
  @Public()
  @RateLimit({
    name: 'hooks.invalid',
    limit: 2,
    windowSeconds: 60,
    per: 'address',
    failuresOnly: true,
  })
  hook() {
    throw new UnauthorizedException('Not signed');
  }

  @Post('hooks/ok')
  @Public()
  @RateLimit({
    name: 'hooks.ok',
    limit: 1,
    windowSeconds: 60,
    per: 'address',
    failuresOnly: true,
  })
  okHook() {
    return { ok: true };
  }

  @Get('free')
  @Public()
  @SkipRateLimit()
  free() {
    return { ok: true };
  }

  @Get('public')
  @Public()
  open() {
    return { ok: true };
  }

  @Get('off')
  @Authenticated()
  @RateLimit({
    name: 'things.off',
    limit: 1,
    windowSeconds: 60,
    per: 'principal',
  })
  off() {
    return { ok: true };
  }
}

describe('RateLimitModule', () => {
  let app: INestApplication;
  let tokens: TestTokens;

  beforeEach(async () => {
    tokens ??= await TestTokens.create();
    const moduleRef = await Test.createTestingModule({
      imports: [
        AuthModule.forRoot({ issuer: tokens.issuer, jwks: tokens.jwks }),
        RateLimitModule.forRoot({
          store: 'memory',
          default: { limit: 3, windowSeconds: 60 },
          overrides: { 'things.off': 'off' },
          trustProxy: 'loopback',
        }),
      ],
      controllers: [ThingsController],
    }).compile();
    app = configureHttpApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const user = (sub: string, organizationId = ORG) =>
    tokens.user({ sub, organizationId, roles: ['member'] });

  it('limits a route per caller and per organization', async () => {
    const alice = await user('alice');
    const bob = await user('bob');
    const create = (token: string) =>
      http().post('/v1/things').set('authorization', `Bearer ${token}`);
    await create(alice).expect(201);
    await create(alice).expect(201);
    const refused = await create(alice).expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // Alice's refusal didn't count for the organization: Bob gets one.
    await create(bob).expect(201);
    await create(bob).expect(429);
    // Another organization counts on its own.
    await create(await user('carol', OTHER_ORG)).expect(201);
  });

  it('applies the default to routes without rules, per caller or address', async () => {
    const alice = await user('alice');
    for (let i = 0; i < 3; i += 1) {
      await http()
        .get('/v1/things')
        .set('authorization', `Bearer ${alice}`)
        .expect(200);
    }
    await http()
      .get('/v1/things')
      .set('authorization', `Bearer ${alice}`)
      .expect(429);
    await http()
      .get('/v1/things')
      .set('authorization', `Bearer ${await user('bob')}`)
      .expect(200);

    for (let i = 0; i < 3; i += 1) {
      await http()
        .get('/v1/public')
        .set('x-forwarded-for', '10.0.0.1')
        .expect(200);
    }
    await http()
      .get('/v1/public')
      .set('x-forwarded-for', '10.0.0.1')
      .expect(429);
    await http()
      .get('/v1/public')
      .set('x-forwarded-for', '10.0.0.2')
      .expect(200);
  });

  it('never limits platform services, skipped routes or rules turned off', async () => {
    const platform = await tokens.service('agora', ['platform:read']);
    for (let i = 0; i < 5; i += 1) {
      await http()
        .get('/v1/things')
        .set('authorization', `Bearer ${platform}`)
        .expect(200);
      await http().get('/v1/free').expect(200);
      await http()
        .get('/v1/off')
        .set('authorization', `Bearer ${await user('alice')}`)
        .expect(200);
    }
  });

  it('counts only refusals for failuresOnly rules, and refuses before the handler', async () => {
    const from = (address: string, path = '/v1/hooks') =>
      http().post(path).set('x-forwarded-for', address);
    await from('10.0.0.1').expect(401);
    await from('10.0.0.1').expect(401);
    const refused = await from('10.0.0.1').expect(429);
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' });
    await from('10.0.0.2').expect(401);
    // Successes never count.
    await from('10.0.0.1', '/v1/hooks/ok').expect(201);
    await from('10.0.0.1', '/v1/hooks/ok').expect(201);
  });
});

describe('MemoryRateLimitStore', () => {
  const count = { key: 'k', limit: 2, windowMs: 60_000 };

  it('counts in windows aligned to their length', async () => {
    const store = new MemoryRateLimitStore();
    const at = 120_000 + 50_000;
    expect(await store.take(count, at)).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(await store.peek(count, at)).toEqual({
      allowed: true,
      remaining: 0,
    });
    expect(await store.take(count, at)).toEqual({
      allowed: true,
      remaining: 0,
    });
    expect(await store.peek(count, at)).toEqual({
      allowed: false,
      retryAfterSeconds: 10,
    });
    expect(await store.take(count, at + 1_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 9,
    });
    // The next minute starts again.
    expect(await store.take(count, 180_000)).toEqual({
      allowed: true,
      remaining: 1,
    });
  });

  it('forgets a key on reset', async () => {
    const store = new MemoryRateLimitStore();
    await store.take(count, 0);
    await store.take(count, 0);
    await store.reset('k');
    expect(await store.peek(count, 0)).toEqual({
      allowed: true,
      remaining: 1,
    });
  });

  it('keeps at most maxKeys windows', async () => {
    const store = new MemoryRateLimitStore(2);
    await store.take({ ...count, key: 'a', limit: 1 }, 0);
    await store.take({ ...count, key: 'b' }, 0);
    await store.take({ ...count, key: 'c' }, 0);
    // `a` was dropped, so it counts from zero again.
    expect(await store.take({ ...count, key: 'a', limit: 1 }, 0)).toEqual({
      allowed: true,
      remaining: 0,
    });
  });
});

describe('parseRateLimitSettings', () => {
  it('reads limits, windows and off', () => {
    expect(
      parseRateLimitSettings(' tasks.create=30/60, default=off ,'),
    ).toEqual({
      'tasks.create': { limit: 30, windowSeconds: 60 },
      default: 'off',
    });
    expect(parseRateLimitSettings('')).toEqual({});
  });

  it('refuses anything else', () => {
    expect(() => parseRateLimitSettings('tasks.create=30')).toThrow();
    expect(() => parseRateLimitSettings('tasks.create=0/60')).toThrow();
  });
});
