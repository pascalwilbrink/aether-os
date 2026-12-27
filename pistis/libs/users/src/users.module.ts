import { Logger, Module, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  EmailSender,
  type Env,
  HealthRegistry,
  LogEmailSender,
  SmtpEmailSender,
} from '@pistis/core';

import {
  ACCOUNT_EMAILS_OPTIONS,
  AccountEmailsService,
  type AccountEmailsOptions,
  pagesBaseUrl,
} from './account-emails.service.js';

import { AccountsService } from './accounts.service.js';
import { EmailTokenEntity } from './email-token.entity.js';
import { PasswordCredentialEntity } from './password-credential.entity.js';
import { PASSWORD_HASHER_OPTIONS, PasswordHasher } from './password-hasher.js';
import { PasswordsService } from './passwords.service.js';
import { RootAccountEntity } from './root-account.entity.js';
import {
  ROOT_ACCOUNT_OPTIONS,
  RootAccountService,
} from './root-account.service.js';
import { UserProviderEntity } from './user-provider.entity.js';
import { UserProviderMapper } from './user-provider.mapper.js';
import { UserProvidersService } from './user-providers.service.js';
import { UserEntity } from './user.entity.js';
import { UserMapper } from './user.mapper.js';
import {
  PasswordsController,
  UserProvidersController,
  UsersController,
} from './users.controller.js';
import { UsersService } from './users.service.js';
import { VerifiedEmails } from './verified-emails.js';
import { MFA_OPTIONS, MfaService, type MfaOptions } from './mfa/mfa.service.js';
import { PasskeysService } from './mfa/passkeys.service.js';
import { RecoveryCodeEntity } from './mfa/recovery-code.entity.js';
import { DEVELOPMENT_MFA_KEY, SecretBox } from './mfa/secret-box.js';
import { UserFactorEntity } from './mfa/user-factor.entity.js';
import { UserFactorsController } from './mfa/user-factors.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      UserProviderEntity,
      PasswordCredentialEntity,
      RootAccountEntity,
      EmailTokenEntity,
      UserFactorEntity,
      RecoveryCodeEntity,
    ]),
  ],
  controllers: [
    UsersController,
    UserProvidersController,
    PasswordsController,
    UserFactorsController,
  ],
  providers: [
    UsersService,
    UserMapper,
    VerifiedEmails,
    UserProvidersService,
    UserProviderMapper,
    AccountsService,
    PasswordsService,
    PasswordHasher,
    {
      provide: PASSWORD_HASHER_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        cost: config.get('PASSWORD_SCRYPT_COST', { infer: true }),
      }),
    },
    AccountEmailsService,
    {
      provide: ACCOUNT_EMAILS_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): AccountEmailsOptions => ({
        baseUrl: pagesBaseUrl(config.get('PISTIS_ISSUER', { infer: true })),
        verificationTtlSeconds: config.get('EMAIL_VERIFICATION_TTL_SECONDS', {
          infer: true,
        }),
        resetTtlSeconds: config.get('PASSWORD_RESET_TTL_SECONDS', {
          infer: true,
        }),
      }),
    },
    {
      provide: EmailSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): EmailSender => {
        const from = config.get('EMAIL_FROM', { infer: true });
        const url = config.get('SMTP_URL', { infer: true });
        if (config.get('EMAIL_DRIVER', { infer: true }) === 'smtp' && url) {
          return new SmtpEmailSender(url, from);
        }
        if (config.get('NODE_ENV', { infer: true }) === 'production') {
          new Logger('Email').warn(
            'EMAIL_DRIVER=log: verification and password reset links are written to the log, not emailed',
          );
        }
        return new LogEmailSender(from);
      },
    },
    MfaService,
    PasskeysService,
    {
      provide: SecretBox,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new SecretBox(
          config
            .get('MFA_ENCRYPTION_KEYS', { infer: true })
            ?.map((key) => Buffer.from(key, 'base64')) ?? [DEVELOPMENT_MFA_KEY],
        ),
    },
    {
      provide: MFA_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MfaOptions => ({
        securityUrl: `${pagesBaseUrl(config.get('PISTIS_ISSUER', { infer: true }))}/account/security`,
        webauthn: webauthnParty(config.get('PISTIS_ISSUER', { infer: true })),
      }),
    },
    RootAccountService,
    {
      provide: ROOT_ACCOUNT_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        enabled: config.get('ROOT_ACCOUNT_ENABLED', { infer: true }),
        login: config.get('ROOT_ACCOUNT_LOGIN', { infer: true }),
        password: config.get('ROOT_ACCOUNT_PASSWORD', { infer: true }),
      }),
    },
  ],
  exports: [
    UsersService,
    UserProvidersService,
    AccountsService,
    PasswordsService,
    RootAccountService,
    AccountEmailsService,
    MfaService,
    PasskeysService,
  ],
})
export class UsersModule {
  constructor(sender: EmailSender, @Optional() health?: HealthRegistry) {
    // The SMTP server, on /health (Krepis's HealthModule). Not required:
    // only emailed links need it, and they're tried again (and asked for
    // again) while it's down.
    if (sender instanceof SmtpEmailSender) {
      health?.register({
        name: 'smtp',
        required: false,
        check: () => sender.verify(),
      });
    }
  }
}

/**
 * WebAuthn's relying party from the issuer: its origin (where Pistis's pages
 * are) and its host name as the RP ID, so passkeys work on every page of it.
 */
export function webauthnParty(issuer: string): MfaOptions['webauthn'] {
  const url = new URL(issuer);
  return { origin: url.origin, rpId: url.hostname, rpName: 'Aether-os' };
}
