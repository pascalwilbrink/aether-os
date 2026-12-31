import {
  type DynamicModule,
  type ModuleMetadata,
  Module,
  type Provider,
} from '@nestjs/common';

import { OrganizationFiles } from './organization-files.js';
import {
  TENANT_EXPORT_OPTIONS,
  type TenantExportOptions,
} from './tenant-export.js';
import { TenantExportListener } from './tenant-export.listener.js';
import { TenantExporter } from './tenant-exporter.js';

export interface TenantExportModuleOptions {
  /** Which rows and columns: the purge's options, and what to leave out. */
  options?: TenantExportOptions;
  imports?: ModuleMetadata['imports'];
  inject?: unknown[];
  /** Where parts are kept: `LoculusOrganizationFiles`, or `UnconfiguredOrganizationFiles`. */
  files: (...args: never[]) => OrganizationFiles | Promise<OrganizationFiles>;
  /**
   * Answer Polis's `organization-export.requested` (the default); Polis
   * itself writes its own part without it.
   */
  listen?: boolean;
}

/**
 * Exports the service's data of an organization when Polis asks
 * (docs/export.md). Import it once, in the app module, with
 * `TENANT_EXPORT_SUBSCRIPTIONS` in the `polis` subscription and
 * `TENANT_EXPORT_EVENTS` in `publish` (EventsModule).
 */
@Module({})
export class TenantExportModule {
  static forRoot(config: TenantExportModuleOptions): DynamicModule {
    const providers: Provider[] = [
      { provide: TENANT_EXPORT_OPTIONS, useValue: config.options ?? {} },
      {
        provide: OrganizationFiles,
        inject: (config.inject ?? []) as never[],
        useFactory: config.files,
      },
      TenantExporter,
    ];
    if (config.listen !== false) providers.push(TenantExportListener);
    return {
      module: TenantExportModule,
      imports: config.imports ?? [],
      providers,
      exports: [TenantExporter, OrganizationFiles],
    };
  }
}
