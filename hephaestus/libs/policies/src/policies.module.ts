import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@hephaestus/core';

import {
  ApprovalPolicies,
  NoApprovalPolicies,
  OpaApprovalPolicies,
} from './approval-policies.js';
import {
  NoPolicyChecks,
  OpaPolicyChecks,
  PolicyChecks,
} from './policy-checks.js';

/**
 * Policy checks on agent runs (../../docs/policies.md): `PolicyChecks`, and
 * `ApprovalPolicies` (which artifacts policy requires approval of), from
 * `POLICY_DRIVER` (`opa` needs `OPA_URL`).
 */
@Module({
  providers: [
    {
      provide: PolicyChecks,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PolicyChecks => {
        if (config.get('POLICY_DRIVER', { infer: true }) !== 'opa') {
          new Logger(PoliciesModule.name).warn(
            'POLICY_DRIVER is none: agent runs are not checked against any policy',
          );
          return new NoPolicyChecks();
        }
        const url = config.get('OPA_URL', { infer: true });
        if (!url) {
          throw new Error('POLICY_DRIVER=opa needs OPA_URL');
        }
        return new OpaPolicyChecks({
          url,
          timeoutMs: config.get('OPA_TIMEOUT_MS', { infer: true }),
          maxDeniedToolCalls: config.get('POLICY_MAX_DENIED_TOOL_CALLS', {
            infer: true,
          }),
        });
      },
    },
    {
      provide: ApprovalPolicies,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ApprovalPolicies => {
        const url = config.get('OPA_URL', { infer: true });
        if (config.get('POLICY_DRIVER', { infer: true }) !== 'opa' || !url) {
          return new NoApprovalPolicies();
        }
        return new OpaApprovalPolicies({
          url,
          timeoutMs: config.get('OPA_TIMEOUT_MS', { infer: true }),
        });
      },
    },
  ],
  exports: [PolicyChecks, ApprovalPolicies],
})
export class PoliciesModule {}
