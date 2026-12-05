import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Transactional } from '@pistis/core';

import { PasswordHasher } from './password-hasher.js';
import { RootAccountEntity } from './root-account.entity.js';
import {
  InvalidCredentialsError,
  RootAccountLastWayInError,
} from './users.errors.js';
import { UsersService } from './users.service.js';

export const ROOT_ACCOUNT_OPTIONS = Symbol('ROOT_ACCOUNT_OPTIONS');

/** What the deployment says about the root account (`ROOT_ACCOUNT_*`). */
export interface RootAccountOptions {
  enabled: boolean;
  login: string;
  password?: string;
}

/** The root account as the `/setup` pages see it. */
export interface RootAccountState {
  enabled: boolean;
  /** Changes whenever the deployment sets its login or password: signs setup sessions out. */
  configuredAt: Date;
}

const ID = 1;

/**
 * The root account (CLAUDE.md, Root account): one login outside the users,
 * for a deployment nobody can sign in to yet. The deployment creates and
 * updates it from configuration at every start (`apply`); a person signed
 * in with it creates their own account and disables it (`disable`).
 *
 * - `ROOT_ACCOUNT_ENABLED=false`: it's disabled, whatever it was.
 * - `true`: created if missing; when the login or password differ from
 *   what's stored (a deliberate update, e.g. to get back in), set and
 *   enabled again; otherwise left as it is, so a person's disabling sticks
 *   across restarts.
 */
@Injectable()
export class RootAccountService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RootAccountService.name);

  constructor(
    @InjectRepository(RootAccountEntity)
    private readonly accounts: Repository<RootAccountEntity>,
    private readonly users: UsersService,
    private readonly hasher: PasswordHasher,
    @Inject(ROOT_ACCOUNT_OPTIONS)
    private readonly options: RootAccountOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const outcome = await this.apply(this.options);
    if (outcome !== 'unchanged') {
      this.logger.log(`Root account ${outcome} by the configuration`);
    }
  }

  /** Brings the stored root account in line with the configuration. */
  @Transactional()
  async apply(
    options: RootAccountOptions,
  ): Promise<'created' | 'updated' | 'disabled' | 'unchanged'> {
    const now = new Date();
    if (options.enabled && options.password) {
      // Instances starting together: one inserts, the others find it.
      const hash = await this.hasher.hash(options.password);
      const inserted = await this.accounts
        .createQueryBuilder()
        .insert()
        .values({
          id: ID,
          login: options.login,
          passwordHash: hash,
          enabled: true,
          configuredAt: now,
          disabledAt: null,
        })
        .orIgnore()
        .returning('id')
        .execute();
      if ((inserted.raw as unknown[]).length) {
        return 'created';
      }
    }
    const account = await this.accounts.findOne({
      where: { id: ID },
      lock: { mode: 'pessimistic_write' },
    });
    if (!account) {
      return 'unchanged';
    }
    if (!options.enabled || !options.password) {
      if (!account.enabled) {
        return 'unchanged';
      }
      await this.accounts.update(ID, { enabled: false, disabledAt: now });
      return 'disabled';
    }
    const same =
      account.login === options.login &&
      (await this.hasher.verify(options.password, account.passwordHash));
    if (same) {
      return 'unchanged';
    }
    await this.accounts.update(ID, {
      login: options.login,
      passwordHash: await this.hasher.hash(options.password),
      enabled: true,
      configuredAt: now,
      disabledAt: null,
    });
    return 'updated';
  }

  /** The root account, or null when there's none. */
  async state(): Promise<RootAccountState | null> {
    const account = await this.accounts.findOneBy({ id: ID });
    return account
      ? { enabled: account.enabled, configuredAt: account.configuredAt }
      : null;
  }

  /**
   * Signs in as root: its state, or `INVALID_CREDENTIALS` (a wrong login or
   * password, no root account, or a disabled one, without saying which).
   */
  async signIn(login: string, password: string): Promise<RootAccountState> {
    const account = await this.accounts.findOneBy({ id: ID });
    if (!account?.enabled || account.login !== login.trim().toLowerCase()) {
      await this.hasher.verifyNothing(password);
      throw new InvalidCredentialsError();
    }
    if (!(await this.hasher.verify(password, account.passwordHash))) {
      throw new InvalidCredentialsError();
    }
    return { enabled: true, configuredAt: account.configuredAt };
  }

  /**
   * Disables the root account (idempotent), once someone can sign in as
   * themselves (`ROOT_ACCOUNT_LAST_WAY_IN` otherwise).
   */
  @Transactional()
  async disable(): Promise<void> {
    const account = await this.accounts.findOne({
      where: { id: ID },
      lock: { mode: 'pessimistic_write' },
    });
    if (!account?.enabled) {
      return;
    }
    if (!(await this.users.hasActiveUser())) {
      throw new RootAccountLastWayInError();
    }
    await this.accounts.update(ID, { enabled: false, disabledAt: new Date() });
  }
}
