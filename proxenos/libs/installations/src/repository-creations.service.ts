import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { AccessControl, DomainError, isUniqueViolation } from '@proxenos/core';
import {
  GitHubApp,
  RepositoryNameTakenError,
  type GitHubRepository,
} from '@proxenos/github';
import { TenancyService } from '@proxenos/tenancy';

import type { NewRepositoryRequest } from './dto/new-repository.request.js';
import type { RepositoryResponse } from './dto/repository.response.js';
import {
  IdempotencyKeyReusedError,
  InstallationNotOrganizationError,
  RepositoryNotCoveredError,
} from './installations.errors.js';
import { InstallationsService } from './installations.service.js';
import { RepositoriesService } from './repositories.service.js';
import { RepositoryCreationEntity } from './repository-creation.entity.js';

/**
 * New repositories on GitHub (`../../docs/git.md`, New repositories): made
 * in the organization an installation is on, then recorded by syncing the
 * installation, so they're available to link like any other.
 *
 * The request is kept before GitHub is called and never inside a
 * transaction with it: a retry with the same `Idempotency-Key` returns
 * what the first made, or, when GitHub's answer was lost, takes over the
 * repository GitHub made with that name.
 */
@Injectable()
export class RepositoryCreationsService {
  private readonly logger = new Logger(RepositoryCreationsService.name);

  constructor(
    @InjectRepository(RepositoryCreationEntity)
    private readonly creations: Repository<RepositoryCreationEntity>,
    private readonly installations: InstallationsService,
    private readonly repositories: RepositoriesService,
    private readonly github: GitHubApp,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
  ) {}

  /** `created` is false when this key made it before. */
  async create(
    organizationId: string,
    installationId: string,
    request: NewRepositoryRequest,
    idempotencyKey: string,
  ): Promise<{ repository: RepositoryResponse; created: boolean }> {
    const installation = await this.installations.findById(
      organizationId,
      installationId,
    );
    const fullName = `${installation.account.login}/${request.name}`;
    const requestedBy = this.access.principal().sub;
    let creation = await this.creations.findOneBy({
      requestedBy,
      idempotencyKey,
    });
    if (creation) {
      this.assertSameRequest(
        creation,
        organizationId,
        installationId,
        fullName,
      );
      if (creation.repositoryId) {
        return {
          repository: await this.repositories.findById(
            organizationId,
            creation.repositoryId,
          ),
          created: false,
        };
      }
    }
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    await this.installations.findActive(organizationId, installationId);
    if (installation.account.type !== 'Organization') {
      throw new InstallationNotOrganizationError(installationId);
    }

    const retry = creation !== null;
    if (!creation) {
      creation = await this.start({
        id: uuidv7(),
        organizationId,
        installationId,
        requestedBy,
        idempotencyKey,
        fullName,
        description: request.description ?? '',
        private: request.private ?? true,
        repositoryId: null,
        createdAt: new Date(),
        completedAt: null,
      });
      this.assertSameRequest(
        creation,
        organizationId,
        installationId,
        fullName,
      );
    }

    const made = await this.createOnGitHub(
      creation,
      installation.externalId,
      installation.account.login,
      request.name,
      retry,
    );
    await this.installations.sync(organizationId, installationId);
    const repository = await this.repositories.findByExternalId(
      installationId,
      made.id,
    );
    if (!repository || repository.status !== 'available') {
      throw new RepositoryNotCoveredError(made.fullName);
    }
    await this.creations.update(
      { id: creation.id },
      { repositoryId: repository.id, completedAt: new Date() },
    );
    this.logger.log(
      `Created ${made.fullName} on GitHub for organization ${organizationId} (installation ${installationId}, by ${requestedBy})`,
    );
    return { repository, created: true };
  }

  /** The pending request, kept; a concurrent one with the key wins and is read back. */
  private async start(
    entity: RepositoryCreationEntity,
  ): Promise<RepositoryCreationEntity> {
    try {
      await this.creations.insert(entity);
      return entity;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.creations.findOneByOrFail({
        requestedBy: entity.requestedBy,
        idempotencyKey: entity.idempotencyKey,
      });
    }
  }

  /**
   * GitHub's repository: made now, or, on a retry whose name GitHub has,
   * the one an earlier attempt made. A first attempt GitHub refused (the
   * name taken, the permission missing) forgets the request, so the key can
   * be used again.
   */
  private async createOnGitHub(
    creation: RepositoryCreationEntity,
    externalInstallationId: string,
    owner: string,
    name: string,
    retry: boolean,
  ): Promise<GitHubRepository> {
    try {
      return await this.github.createRepository(externalInstallationId, owner, {
        name,
        description: creation.description,
        private: creation.private,
      });
    } catch (error) {
      if (retry && error instanceof RepositoryNameTakenError) {
        const existing = await this.github.repository(
          externalInstallationId,
          creation.fullName,
        );
        if (existing) return existing;
      }
      if (!retry && error instanceof DomainError) {
        await this.creations.delete({ id: creation.id });
      }
      throw error;
    }
  }

  private assertSameRequest(
    creation: RepositoryCreationEntity,
    organizationId: string,
    installationId: string,
    fullName: string,
  ): void {
    if (
      creation.organizationId !== organizationId ||
      creation.installationId !== installationId ||
      creation.fullName.toLowerCase() !== fullName.toLowerCase()
    ) {
      throw new IdempotencyKeyReusedError();
    }
  }
}
