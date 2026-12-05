import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@themis/core';

import { findBasePolicies } from './base-policies.js';
import { OPA_CLI_OPTIONS, OpaCli, type OpaCliOptions } from './opa-cli.js';
import { RegoToolchain } from './rego-toolchain.js';

/** Checking versions and building bundles with the `opa` binary (`OPA_PATH`). */
@Module({
  providers: [
    {
      provide: OPA_CLI_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): OpaCliOptions => ({
        opaPath: config.get('OPA_PATH', { infer: true }),
        timeoutMs: config.get('OPA_TIMEOUT_MS', { infer: true }),
        basePolicies: findBasePolicies(),
      }),
    },
    {
      provide: RegoToolchain,
      inject: [OPA_CLI_OPTIONS],
      useFactory: (options: OpaCliOptions) => new OpaCli(options),
    },
  ],
  exports: [RegoToolchain, OPA_CLI_OPTIONS],
})
export class RegoModule {}
