import {
  Logger,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AgentsModule } from '@pylon/agents';
import { CatalogModule } from '@pylon/catalog';
import type { Env } from '@pylon/core';
import { KeysModule } from '@pylon/keys';
import { UsageModule } from '@pylon/usage';

import { EmbeddingsController } from './embeddings.controller.js';
import { EmbeddingsService } from './embeddings.service.js';
import { ImageTextsController } from './image-texts.controller.js';
import { ImageTextsService } from './image-texts.service.js';
import { ModelGateway } from './model-gateway.js';
import {
  ModelPolicies,
  NoModelPolicies,
  OpaModelPolicies,
} from './model-policies.js';
import { PassThroughService, PROVIDER_URLS } from './pass-through.service.js';
import type { ProviderUrls } from './provider-apis.js';
import {
  PROVIDER_CLIENT_OPTIONS,
  ProviderClient,
  type ProviderClientOptions,
} from './provider-client.js';
import { ProviderKeyHeaders } from './provider-key-headers.middleware.js';
import { ModelPolicyChecksController } from './model-policy-checks.controller.js';
import { ProvidersController } from './providers.controller.js';

/** Model calls (passed through) and embeddings (docs/pylon.md). */
@Module({
  imports: [AgentsModule, CatalogModule, KeysModule, UsageModule],
  controllers: [
    ProvidersController,
    EmbeddingsController,
    ImageTextsController,
    ModelPolicyChecksController,
  ],
  providers: [
    ModelGateway,
    PassThroughService,
    EmbeddingsService,
    ImageTextsService,
    ProviderClient,
    {
      // POLICY_DRIVER (docs/policies.md, Models).
      provide: ModelPolicies,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ModelPolicies => {
        if (config.get('POLICY_DRIVER', { infer: true }) !== 'opa') {
          new Logger('ModelPolicies').warn(
            'POLICY_DRIVER=none: no model policy is checked; every model is allowed.',
          );
          return new NoModelPolicies();
        }
        const url = config.get('OPA_URL', { infer: true });
        if (!url) {
          throw new Error('POLICY_DRIVER=opa needs OPA_URL');
        }
        return new OpaModelPolicies({
          url,
          timeoutMs: config.get('OPA_TIMEOUT_MS', { infer: true }),
        });
      },
    },
    {
      provide: PROVIDER_CLIENT_OPTIONS,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<Env, true>,
      ): ProviderClientOptions => ({
        retries: config.get('PROVIDER_RETRIES', { infer: true }),
        timeoutMs: config.get('PROVIDER_TIMEOUT_MS', { infer: true }),
        allowPrivate: config.get('MODEL_ENDPOINT_ALLOW_PRIVATE', {
          infer: true,
        }),
      }),
    },
    {
      provide: PROVIDER_URLS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ProviderUrls => ({
        anthropic: config.get('ANTHROPIC_API_URL', { infer: true }),
        openai: config.get('OPENAI_API_URL', { infer: true }),
        mistral: config.get('MISTRAL_API_URL', { infer: true }),
        google: config.get('GOOGLE_API_URL', { infer: true }),
      }),
    },
  ],
})
export class GatewayModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(ProviderKeyHeaders)
      .forRoutes({ path: 'providers/*path', method: RequestMethod.POST });
  }
}
