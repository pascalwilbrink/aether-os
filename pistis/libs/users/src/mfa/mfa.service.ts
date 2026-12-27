import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Not, Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { Transactional } from '@pistis/core';

import { AccountEmailsService } from '../account-emails.service.js';
import type { UserResponse } from '../dto/user.response.js';
import { UsersService } from '../users.service.js';
import { type MfaNotice, mfaNoticeEmail } from './mfa-emails.js';
import { RecoveryCodeEntity } from './recovery-code.entity.js';
import {
  hashRecoveryCode,
  newRecoveryCodes,
  normalizeRecoveryCode,
} from './recovery-codes.js';
import { SecretBox } from './secret-box.js';
import {
  base32Encode,
  matchTotp,
  newTotpSecret,
  normalizeTotpCode,
  otpauthUri,
} from './totp.js';
import { UserFactorEntity, type UserFactorKind } from './user-factor.entity.js';

export const MFA_OPTIONS = Symbol('MFA_OPTIONS');

export interface MfaOptions {
  /** The Security page, for emails: `<pages>/account/security`. */
  securityUrl: string;
  /**
   * WebAuthn's relying party (`PasskeysService`): Pistis's pages' origin
   * (`https://pistis.example.com`) and its host name, the credentials' RP ID.
   */
  webauthn: { origin: string; rpId: string; rpName: string };
}

/** How long an authenticator app being added waits for its first code. */
export const TOTP_SETUP_SECONDS = 10 * 60;

/** A factor as the person and the operator see it: never its secret. */
export interface FactorSummary {
  id: string;
  kind: UserFactorKind;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** A passkey's: synced (true) or bound to one device (false); null for an app. */
  backedUp: boolean | null;
}

export interface UserFactors {
  mfaEnabled: boolean;
  items: FactorSummary[];
  recoveryCodesLeft: number;
}

/** An authenticator app being added: what its page shows. */
export interface TotpSetup {
  factorId: string;
  name: string;
  /** The secret in base32, to type into an app. */
  secret: string;
  /** `otpauth://…`, for the QR code. */
  uri: string;
}

/** How a second factor was proved (`amrOf` in `@pistis/oidc` turns it into `amr`). */
export type SecondFactorResult =
  | { method: 'otp' }
  | { method: 'recovery_code'; recoveryCodesLeft: number }
  | { method: 'webauthn'; backedUp: boolean };

/** The setup is gone: confirmed already, replaced, or older than 10 minutes. */
export class TotpSetupExpiredError extends Error {}
/** The code didn't match. */
export class InvalidSecondFactorError extends Error {}

/**
 * Users' second factors (`../../../../docs/mfa.md`, build step 1):
 * authenticator apps (TOTP) and recovery codes. Adding the first factor
 * turns MFA on for the user (`users.mfa_enabled`, `user.updated`) and makes
 * their recovery codes; removing the last turns it off and drops them.
 * Every change is emailed to the person. Changes lock the user's row, so
 * they take turns; a code is used with a conditional update, so two
 * requests with the same code can't both succeed.
 */
@Injectable()
export class MfaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MfaService.name);
  private pruning?: NodeJS.Timeout;

  constructor(
    @InjectRepository(UserFactorEntity)
    private readonly factors: Repository<UserFactorEntity>,
    @InjectRepository(RecoveryCodeEntity)
    private readonly codes: Repository<RecoveryCodeEntity>,
    private readonly users: UsersService,
    private readonly emails: AccountEmailsService,
    private readonly box: SecretBox,
    @Inject(MFA_OPTIONS) private readonly options: MfaOptions,
  ) {}

  onModuleInit(): void {
    // Apps someone started adding and never confirmed, hourly.
    this.pruning = setInterval(() => {
      this.prune().catch((error: unknown) =>
        this.logger.warn(
          `Pruning unconfirmed factors failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }, 3_600_000);
    this.pruning.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.pruning);
  }

  async list(userId: string): Promise<UserFactors> {
    const user = await this.users.findById(userId);
    const [factors, recoveryCodesLeft] = await Promise.all([
      this.factors.find({
        where: { userId, confirmedAt: Not(IsNull()) },
        order: { createdAt: 'ASC' },
      }),
      this.codes.countBy({ userId, usedAt: IsNull() }),
    ]);
    return {
      mfaEnabled: user.mfaEnabled,
      items: factors.map(summary),
      recoveryCodesLeft,
    };
  }

  /**
   * Starts adding an authenticator app: a new secret, kept sealed but not
   * counted until `confirmTotp`. One at a time: an earlier unconfirmed one
   * is dropped. `account` labels it in the app (the person's login).
   */
  @Transactional()
  async startTotp(
    userId: string,
    name: string,
    account: string,
  ): Promise<TotpSetup> {
    await this.users.lock(userId);
    await this.factors.delete({ userId, confirmedAt: IsNull() });
    const secret = newTotpSecret();
    const id = uuidv7();
    const sealed = this.box.seal(secret, sealContext(id, userId));
    await this.factors.insert({
      id,
      userId,
      kind: 'totp',
      name,
      secretCiphertext: sealed.ciphertext,
      keyId: sealed.keyId,
      lastStep: null,
      confirmedAt: null,
      createdAt: new Date(),
      lastUsedAt: null,
    });
    return setupOf(id, name, secret, account);
  }

  /** The app being added, to show again (a wrong code); `TotpSetupExpiredError` if gone. */
  async pendingTotp(
    userId: string,
    factorId: string,
    account: string,
  ): Promise<TotpSetup> {
    const factor = await this.findPending(userId, factorId);
    return setupOf(factor.id, factor.name, this.secretOf(factor), account);
  }

  /**
   * Confirms the app being added with a code it produced. The first factor
   * turns MFA on and returns the new recovery codes, to show once; null
   * otherwise.
   */
  @Transactional()
  async confirmTotp(
    userId: string,
    factorId: string,
    code: string,
    now = new Date(),
  ): Promise<string[] | null> {
    await this.users.lock(userId);
    const factor = await this.findPending(userId, factorId, now);
    const typed = normalizeTotpCode(code);
    const step =
      typed === null
        ? null
        : matchTotp(this.secretOf(factor), typed, now.getTime(), null);
    if (step === null) {
      throw new InvalidSecondFactorError();
    }
    await this.factors.update(
      { id: factor.id },
      { confirmedAt: now, lastStep: step, lastUsedAt: now },
    );
    return this.factorAdded(userId, factor.name, now);
  }

  /**
   * After a factor of any kind was added (in the caller's transaction, the
   * user's row locked): the first turns MFA on and returns the new recovery
   * codes, to show once; null otherwise. The person is emailed.
   */
  async factorAdded(
    userId: string,
    name: string,
    now = new Date(),
  ): Promise<string[] | null> {
    const user = await this.users.findById(userId);
    let recoveryCodes: string[] | null = null;
    if (!user.mfaEnabled) {
      await this.users.setMfaEnabled(userId, true);
      recoveryCodes = await this.replaceRecoveryCodes(userId, now);
    }
    this.notify(user, { kind: 'factor-added', name }, now);
    return recoveryCodes;
  }

  /** Emails the person that a recovery code was used; how many are left. */
  private async recoveryCodeUsed(userId: string, now: Date): Promise<number> {
    const left = await this.codes.countBy({ userId, usedAt: IsNull() });
    this.notify(
      await this.users.findById(userId),
      { kind: 'recovery-code-used', left },
      now,
    );
    return left;
  }

  /**
   * Checks a second factor at sign-in: a code from one of the user's apps,
   * or one of their recovery codes (each works once). Null when it's
   * neither.
   */
  @Transactional()
  async verify(
    userId: string,
    code: string,
    now = new Date(),
  ): Promise<SecondFactorResult | null> {
    const totp = normalizeTotpCode(code);
    if (totp !== null) {
      return (await this.verifyTotp(userId, totp, now))
        ? { method: 'otp' }
        : null;
    }
    const recovery = normalizeRecoveryCode(code);
    if (recovery === null) return null;
    const used = await this.codes.update(
      { userId, codeHash: hashRecoveryCode(recovery), usedAt: IsNull() },
      { usedAt: now },
    );
    if (!used.affected) return null;
    return {
      method: 'recovery_code',
      recoveryCodesLeft: await this.recoveryCodeUsed(userId, now),
    };
  }

  /** Removes a factor; the last one turns MFA off and drops the recovery codes. False if it isn't theirs. */
  @Transactional()
  async remove(userId: string, factorId: string): Promise<boolean> {
    await this.users.lock(userId);
    const factor = await this.factors.findOneBy({
      id: factorId,
      userId,
      confirmedAt: Not(IsNull()),
    });
    if (!factor) return false;
    await this.factors.delete({ id: factor.id });
    const left = await this.factors.countBy({
      userId,
      confirmedAt: Not(IsNull()),
    });
    if (left === 0) {
      await this.codes.delete({ userId });
      await this.users.setMfaEnabled(userId, false);
    }
    this.notify(await this.users.findById(userId), {
      kind: 'factor-removed',
      name: factor.name,
      mfaOff: left === 0,
    });
    return true;
  }

  /** New recovery codes, replacing the old ones; only while MFA is on. */
  @Transactional()
  async regenerateRecoveryCodes(userId: string): Promise<string[] | null> {
    await this.users.lock(userId);
    const user = await this.users.findById(userId);
    if (!user.mfaEnabled) return null;
    const codes = await this.replaceRecoveryCodes(userId, new Date());
    this.notify(user, { kind: 'recovery-codes-made' });
    return codes;
  }

  /**
   * The operator's reset (`POST /v1/users/{userId}/factors/reset`): every
   * factor and recovery code removed, MFA off; the person is emailed when
   * there was anything to remove.
   */
  @Transactional()
  async reset(userId: string): Promise<UserResponse> {
    await this.users.lock(userId);
    const user = await this.users.findById(userId);
    if (user.status === 'deleted') {
      return user;
    }
    const removed = await this.factors.delete({ userId });
    await this.codes.delete({ userId });
    await this.users.setMfaEnabled(userId, false);
    if (removed.affected || user.mfaEnabled) {
      this.notify(user, { kind: 'factors-reset' });
    }
    return this.users.findById(userId);
  }

  /** Deletes everything of an erased account's, quietly (`docs/deletion.md`). */
  @Transactional()
  async forget(userId: string): Promise<void> {
    await this.factors.delete({ userId });
    await this.codes.delete({ userId });
  }

  /** Drops apps never confirmed within `TOTP_SETUP_SECONDS` (any user's). */
  async prune(now = new Date()): Promise<number> {
    const result = await this.factors.delete({
      confirmedAt: IsNull(),
      createdAt: LessThan(new Date(now.getTime() - TOTP_SETUP_SECONDS * 1000)),
    });
    return result.affected ?? 0;
  }

  private async verifyTotp(
    userId: string,
    code: string,
    now: Date,
  ): Promise<boolean> {
    const factors = await this.factors.findBy({
      userId,
      kind: 'totp',
      confirmedAt: Not(IsNull()),
    });
    for (const factor of factors) {
      const step = matchTotp(
        this.secretOf(factor),
        code,
        now.getTime(),
        factor.lastStep,
      );
      if (step === null) continue;
      // Only if no one used this step (or a later one) meanwhile.
      const used = await this.factors
        .createQueryBuilder()
        .update()
        .set({ lastStep: step, lastUsedAt: now })
        .where('id = :id', { id: factor.id })
        .andWhere('(last_step IS NULL OR last_step < :step)', { step })
        .execute();
      if (used.affected) return true;
    }
    return false;
  }

  private async replaceRecoveryCodes(
    userId: string,
    now: Date,
  ): Promise<string[]> {
    const codes = newRecoveryCodes();
    await this.codes.delete({ userId });
    await this.codes.insert(
      codes.map((code) => ({
        id: uuidv7(),
        userId,
        codeHash: hashRecoveryCode(code),
        usedAt: null,
        createdAt: now,
      })),
    );
    return codes;
  }

  private async findPending(
    userId: string,
    factorId: string,
    now = new Date(),
  ): Promise<UserFactorEntity> {
    const factor = await this.factors.findOneBy({
      id: factorId,
      userId,
      confirmedAt: IsNull(),
    });
    if (
      !factor ||
      factor.createdAt.getTime() + TOTP_SETUP_SECONDS * 1000 <= now.getTime()
    ) {
      throw new TotpSetupExpiredError();
    }
    return factor;
  }

  private secretOf(factor: UserFactorEntity): Buffer {
    if (!factor.secretCiphertext || !factor.keyId) {
      throw new Error(`Factor ${factor.id} has no TOTP secret`);
    }
    return this.box.open(
      { ciphertext: factor.secretCiphertext, keyId: factor.keyId },
      sealContext(factor.id, factor.userId),
    );
  }

  private notify(user: UserResponse, notice: MfaNotice, at = new Date()): void {
    this.emails.notify(
      user,
      mfaNoticeEmail(notice, {
        displayName: user.displayName,
        at,
        securityUrl: this.options.securityUrl,
      }),
    );
  }
}

/** What a sealed secret is bound to: its factor and its user. */
function sealContext(factorId: string, userId: string): string {
  return `user-factor:${factorId}:${userId}`;
}

function setupOf(
  factorId: string,
  name: string,
  secret: Buffer,
  account: string,
): TotpSetup {
  return {
    factorId,
    name,
    secret: base32Encode(secret),
    uri: otpauthUri(secret, account),
  };
}

function summary(factor: UserFactorEntity): FactorSummary {
  return {
    id: factor.id,
    kind: factor.kind,
    name: factor.name,
    createdAt: factor.createdAt.toISOString(),
    lastUsedAt: factor.lastUsedAt?.toISOString() ?? null,
    backedUp: factor.kind === 'webauthn' ? factor.backedUp === true : null,
  };
}
