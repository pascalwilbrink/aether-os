import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type FactoryProvider,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import { DataSource } from 'typeorm';

import {
  MemoryRateLimitStore,
  PostgresRateLimitStore,
  RateLimitStore,
} from './rate-limit-store.js';
import { RateLimitInterceptor } from './rate-limit.interceptor.js';
import {
  RATE_LIMIT_OPTIONS,
  resolveRateLimitOptions,
  type RateLimitOptions,
} from './rate-limit.options.js';

const RAW_OPTIONS = Symbol('RATE_LIMIT_RAW_OPTIONS');

/** Sets `trust proxy`, and prunes ended windows of a Postgres store. */
@Injectable()
class RateLimitLifecycle implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('RateLimits');
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;

  constructor(
    @Inject(RAW_OPTIONS) private readonly options: RateLimitOptions,
    private readonly store: RateLimitStore,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  onApplicationBootstrap(): void {
    const instance = this.adapterHost.httpAdapter?.getInstance() as
      { set?: (name: string, value: unknown) => void } | undefined;
    if (this.options.trustProxy !== undefined) {
      instance?.set?.('trust proxy', this.options.trustProxy);
    }
    const interval = this.options.pruneIntervalMs ?? 60_000;
    const store = this.store;
    if (store instanceof PostgresRateLimitStore && interval > 0) {
      this.timer = setInterval(() => {
        this.running = store.prune().catch((error: unknown) => {
          this.logger.warn(
            `Pruning rate limit windows failed: ${(error as Error).message}`,
          );
        });
      }, interval);
      this.timer.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }
}

/**
 * Rate limits on a service's HTTP API (`../docs/api.md`, Rate limiting):
 * `@RateLimit` rules on routes, a default for the others, counted in the
 * service's Postgres (shared by its instances) or in memory.
 *
 * ```ts
 * RateLimitModule.forRootAsync({
 *   inject: [ConfigService],
 *   useFactory: (config) => ({
 *     store: 'postgres',
 *     default: { limit: 600, windowSeconds: 60 },
 *     overrides: config.get('RATE_LIMITS'),
 *     trustProxy: config.get('TRUST_PROXY'),
 *   }),
 * })
 * ```
 */
@Global()
@Module({})
export class RateLimitModule {
  static forRoot(options: RateLimitOptions): DynamicModule {
    return RateLimitModule.build({ provide: RAW_OPTIONS, useValue: options });
  }

  static forRootAsync(
    options: Omit<
      FactoryProvider<RateLimitOptions | Promise<RateLimitOptions>>,
      'provide'
    > & { imports?: DynamicModule['imports'] },
  ): DynamicModule {
    const { imports, ...factory } = options;
    return {
      ...RateLimitModule.build({ provide: RAW_OPTIONS, ...factory }),
      imports,
    };
  }

  private static build(
    raw: DynamicModule['providers'] extends (infer P)[] | undefined ? P : never,
  ): DynamicModule {
    return {
      module: RateLimitModule,
      providers: [
        raw,
        {
          provide: RATE_LIMIT_OPTIONS,
          inject: [RAW_OPTIONS],
          useFactory: resolveRateLimitOptions,
        },
        {
          provide: RateLimitStore,
          inject: [RAW_OPTIONS, { token: DataSource, optional: true }],
          useFactory: (
            options: RateLimitOptions,
            dataSource: DataSource | undefined,
          ): RateLimitStore => {
            if (options.store === 'memory') {
              return new MemoryRateLimitStore();
            }
            if (!dataSource) {
              throw new Error(
                'RateLimitModule with store postgres needs TypeORM’s DataSource',
              );
            }
            return new PostgresRateLimitStore(dataSource);
          },
        },
        RateLimitLifecycle,
        { provide: APP_INTERCEPTOR, useClass: RateLimitInterceptor },
      ],
      exports: [RateLimitStore],
    };
  }
}
