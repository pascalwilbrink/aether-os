import { AccountController } from './account.controller.js';
import { AccountErasureService } from './account-erasure.service.js';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ServiceTokens, type Env } from '@pistis/core';
import { ServiceAccountsModule } from '@pistis/service-accounts';
import { UsersModule } from '@pistis/users';

import {
  HttpPolisDirectory,
  POLIS_DIRECTORY_OPTIONS,
  type PolisDirectoryOptions,
} from './http-polis-directory.js';
import { InteractionsController } from './interactions.controller.js';
import { JwksController } from './jwks.controller.js';
import { OidcPayloadEntity } from './oidc-payload.entity.js';
import { OidcProviderService } from './oidc-provider.service.js';
import { OrganizationUsersController } from './organization-users.controller.js';
import { OrganizationUsersService } from './organization-users.service.js';
import { PolisDirectory } from './polis-directory.js';
import { RateLimits } from './rate-limits.js';
import { SignInAudit } from './sign-in-audit.js';
import { MfaRequirements } from './mfa-requirements.js';
import { MfaSetupController } from './mfa-setup.controller.js';
import { SecondFactorSignIn } from './second-factor-sign-in.js';
import { WebAuthnChallenges } from './webauthn-challenges.js';
import { PasskeyCeremonies } from './passkey-ceremonies.js';
import { PasskeySignInController } from './passkey-sign-in.controller.js';
import { AccountSessions } from './account-sessions.js';
import { SecurityController } from './security.controller.js';
import { SetupController } from './setup.controller.js';
import { SetupSessions } from './setup-sessions.js';
import { signingKeys } from './signing-keys.js';
import {
  PistisServiceTokens,
  SIGNING_KEYS,
  TokenSigner,
} from './token-signer.js';
import { TokenExchange } from './token-exchange.js';
import { UpstreamSignInService } from './upstream/upstream-sign-in.service.js';
import { UserErasureController } from './user-erasure.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([OidcPayloadEntity]),
    UsersModule,
    ServiceAccountsModule,
  ],
  controllers: [
    AccountController,
    InteractionsController,
    JwksController,
    MfaSetupController,
    OrganizationUsersController,
    PasskeySignInController,
    SecurityController,
    SetupController,
    UserErasureController,
  ],
  providers: [
    OidcProviderService,
    UpstreamSignInService,
    RateLimits,
    SignInAudit,
    SecondFactorSignIn,
    MfaRequirements,
    WebAuthnChallenges,
    PasskeyCeremonies,
    AccountSessions,
    SetupSessions,
    OrganizationUsersService,
    AccountErasureService,
    {
      provide: SIGNING_KEYS,
      inject: [ConfigService],
      // Outside production without PISTIS_SIGNING_KEYS: one key per start.
      useFactory: (config: ConfigService<Env, true>) =>
        signingKeys(config.get('PISTIS_SIGNING_KEYS', { infer: true })),
    },
    TokenSigner,
    TokenExchange,
    { provide: ServiceTokens, useClass: PistisServiceTokens },
    {
      provide: POLIS_DIRECTORY_OPTIONS,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<Env, true>,
      ): PolisDirectoryOptions => ({
        baseUrl: config.get('POLIS_URL', { infer: true }),
      }),
    },
    { provide: PolisDirectory, useClass: HttpPolisDirectory },
  ],
  exports: [OidcProviderService, SIGNING_KEYS, TokenSigner],
})
export class OidcModule {}
