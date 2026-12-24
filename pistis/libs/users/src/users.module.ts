import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { EmailSender, type Env, LogEmailSender } from '@pistis/core';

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

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      UserProviderEntity,
      PasswordCredentialEntity,
      RootAccountEntity,
      EmailTokenEntity,
    ]),
  ],
  controllers: [UsersController, UserProvidersController, PasswordsController],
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
        // EMAIL_DRIVER=log is the only driver for now: the mock.
        if (config.get('NODE_ENV', { infer: true }) === 'production') {
          new Logger('Email').warn(
            'EMAIL_DRIVER=log: verification and password reset links are written to the log, not emailed',
          );
        }
        return new LogEmailSender(config.get('EMAIL_FROM', { infer: true }));
      },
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
  ],
})
export class UsersModule {}
