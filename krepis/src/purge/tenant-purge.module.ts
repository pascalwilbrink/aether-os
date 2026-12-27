import { type DynamicModule, Module } from '@nestjs/common';

import { TenantPurgeListener } from './tenant-purge.listener.js';
import {
  TENANT_PURGE_OPTIONS,
  type TenantPurgeOptions,
} from './tenant-purge.js';
import { TenantPurger } from './tenant-purger.js';

/**
 * Deletes the service's data of an organization or project Polis deleted
 * (docs/deletion.md). Import it once, in the app module, with
 * `TENANT_PURGE_SUBSCRIPTIONS` in the `polis` subscription and
 * `TENANT_PURGE_COMPLETED` in `publish` (EventsModule).
 */
@Module({})
export class TenantPurgeModule {
  static forRoot(options: TenantPurgeOptions = {}): DynamicModule {
    return {
      module: TenantPurgeModule,
      providers: [
        { provide: TENANT_PURGE_OPTIONS, useValue: options },
        TenantPurger,
        TenantPurgeListener,
      ],
      exports: [TenantPurger, TenantPurgeListener],
    };
  }
}
