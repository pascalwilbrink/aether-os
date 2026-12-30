import {
  type DynamicModule,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnModuleInit,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import type { DomainEvent } from '../event/domain-event.js';
import { EVENTS_OPTIONS, type EventsOptions } from '../event/events.options.js';
import {
  ErasureLedger,
  type ErasureLedgerEnv,
  erasureEntry,
  erasureLedgerFromEnv,
} from './erasure-ledger.js';

const ERASURE_EVENTS = Symbol('ERASURE_EVENTS');

/**
 * Records the service's own erasure events in the ledger, as they're
 * emitted: inside the transaction that erases, so a write that fails rolls
 * the erasure back (an erasure isn't done until it's recorded).
 */
@Injectable()
export class ErasureLedgerRecorder implements OnModuleInit {
  private readonly logger = new Logger(ErasureLedgerRecorder.name);

  constructor(
    private readonly ledger: ErasureLedger,
    private readonly emitter: EventEmitter2,
    @Inject(EVENTS_OPTIONS) private readonly options: EventsOptions,
    @Inject(ERASURE_EVENTS) private readonly eventTypes: readonly string[],
  ) {}

  onModuleInit(): void {
    if (!this.ledger.enabled) {
      this.logger.log('No erasure ledger (ERASURE_LEDGER_BUCKET unset)');
      return;
    }
    const { service } = this.options;
    for (const eventType of this.eventTypes) {
      // DomainEvents.emit awaits it (emitAsync): a rejection fails the
      // emit, like @OnDomainEvent's handlers.
      this.emitter.on(
        `${service}.${eventType}`,
        (event: DomainEvent<unknown>) =>
          this.ledger.record(erasureEntry(service, event)),
      );
    }
  }
}

/**
 * The erasure ledger (`../docs/backups.md`, Deletions), for a service that
 * erases: `ErasureLedgerModule.forRootAsync({ events: ['user.deleted'],
 * inject: [ConfigService], useFactory: (config) => <its ERASURE_LEDGER_*> })`
 * (`zErasureLedgerEnv`). Needs EventsModule.
 */
@Module({})
export class ErasureLedgerModule {
  static forRootAsync(options: {
    /** The service's own event types that erase. */
    events: readonly string[];
    imports?: DynamicModule['imports'];
    inject?: unknown[];
    useFactory: (
      ...args: never[]
    ) => ErasureLedgerEnv | Promise<ErasureLedgerEnv>;
  }): DynamicModule {
    return {
      module: ErasureLedgerModule,
      imports: options.imports,
      providers: [
        { provide: ERASURE_EVENTS, useValue: options.events },
        {
          provide: ErasureLedger,
          inject: (options.inject ?? []) as never[],
          useFactory: async (...args: never[]) =>
            erasureLedgerFromEnv(await options.useFactory(...args)),
        },
        ErasureLedgerRecorder,
      ],
      exports: [ErasureLedger],
    };
  }
}
