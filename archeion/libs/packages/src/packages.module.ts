import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ClientCredentialsServiceTokens, type Env } from '@archeion/core';

import {
  LoculusPackageStore,
  PackageStore,
  UnconfiguredPackageStore,
} from './package-store.js';

/** Where packages are kept: Loculus, with Archeion's own token (`files:manage`). */
@Module({
  providers: [
    {
      provide: PackageStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PackageStore => {
        const url = config.get('LOCULUS_URL', { infer: true });
        return url
          ? new LoculusPackageStore(
              url,
              new ClientCredentialsServiceTokens({
                issuer: config.get('PISTIS_ISSUER', { infer: true }),
                clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
                clientSecret: config.get('PISTIS_CLIENT_SECRET', {
                  infer: true,
                }),
                scope: 'files:manage',
              }),
            )
          : new UnconfiguredPackageStore();
      },
    },
  ],
  exports: [PackageStore],
})
export class PackagesModule {}
