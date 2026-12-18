import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { UserProviderEntity } from './user-provider.entity.js';

/**
 * Whether a user's email address is verified: one of their linked
 * identities last reported `email_verified` for that address (compared
 * trimmed and case-insensitively). Pistis's own password identities never
 * verify an address. Read only, for `UsersService`.
 */
@Injectable()
export class VerifiedEmails {
  constructor(
    @InjectRepository(UserProviderEntity)
    private readonly providers: Repository<UserProviderEntity>,
  ) {}

  async isVerified(userId: string, email: string | null): Promise<boolean> {
    const address = normalized(email);
    if (!address) {
      return false;
    }
    const verified = await this.providers.find({
      where: { userId, emailVerified: true },
      select: { email: true },
    });
    return verified.some((identity) => normalized(identity.email) === address);
  }
}

function normalized(email: string | null): string | null {
  const value = email?.trim().toLowerCase();
  return value ? value : null;
}
