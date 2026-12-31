import { ServiceUnavailableException } from '@nestjs/common';

import { DomainError } from '@proxenos/core';

/** What Proxenos knows about a GitHub App installation. */
export interface GitHubInstallation {
  id: string;
  account: { login: string; type: 'Organization' | 'User' };
  repositorySelection: 'all' | 'selected';
  suspended: boolean;
}

/** A repository an installation covers. */
export interface GitHubRepository {
  id: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
}

/** Someone's role on a repository, from GitHub; `none` without access. */
export type RepositoryPermission =
  'admin' | 'maintain' | 'write' | 'triage' | 'read' | 'none';

/** The files of a repository at a branch's head (`GitHubApp.files`). */
export interface GitHubFileTree {
  commit: string;
  files: { path: string; sha: string; size: number }[];
  /** GitHub listed only part of a very large repository. */
  truncated: boolean;
}

/** A repository as the installation's calls name it. */
export interface GitHubRepositoryRef {
  /** GitHub's repository ID: tokens are narrowed to it. */
  id: string;
  fullName: string;
}

/** A repository to create in an installation's organization. */
export interface NewGitHubRepository {
  name: string;
  description: string;
  private: boolean;
}

/** GitHub's per-token permissions (docs/git.md: never `workflows`). */
export type GitHubPermissions = Partial<
  Record<
    | 'contents'
    | 'metadata'
    | 'pull_requests'
    | 'issues'
    | 'checks'
    | 'administration',
    'read' | 'write'
  >
>;

/**
 * The GitHub App, behind a port (docs/engineering.md: external systems
 * behind injected interfaces), so tests use a fake GitHub and other
 * providers can follow. Methods throw `GitHubUnavailableError` when GitHub
 * (or the app's secrets) can't be reached, and `GitHubNotConfiguredError`
 * when no app is configured.
 */
export abstract class GitHubApp {
  /** Whether an app is configured at all. */
  abstract get configured(): boolean;

  /** The app's installation page, which sends the person back with `state`. */
  abstract installUrl(state: string): string;

  /**
   * Whether the person who authorized `code` (GitHub's OAuth during
   * installation) can access the installation, i.e. installed or
   * administers it. False for an invalid or used code.
   */
  abstract userCanAccessInstallation(
    code: string,
    installationId: string,
  ): Promise<boolean>;

  /** The installation, or null if GitHub doesn't know it (uninstalled). */
  abstract installation(
    installationId: string,
  ): Promise<GitHubInstallation | null>;

  /**
   * Uninstalls the app from the account the installation is on (as the
   * app: `DELETE /app/installations/{id}`), for an organization that was
   * deleted (docs/deletion.md). Already gone is fine.
   */
  abstract uninstall(installationId: string): Promise<void>;

  /** Every repository the installation covers. */
  abstract repositories(installationId: string): Promise<GitHubRepository[]>;

  /**
   * Creates a repository in the organization `owner` the installation is on
   * (an installation token with `administration: write`), with a first
   * commit (GitHub's README), so it has a default branch for tasks to work
   * from. `RepositoryNameTakenError` when the name exists there,
   * `GitHubPermissionMissingError` when the app may not create repositories.
   */
  abstract createRepository(
    installationId: string,
    owner: string,
    repository: NewGitHubRepository,
  ): Promise<GitHubRepository>;

  /** A repository by `owner/name`, as the installation sees it; null when it can't. */
  abstract repository(
    installationId: string,
    fullName: string,
  ): Promise<GitHubRepository | null>;

  /** An installation token for one repository with these permissions (at most an hour). */
  abstract createToken(
    installationId: string,
    repositoryId: string,
    permissions: GitHubPermissions,
  ): Promise<{ token: string; expiresAt: Date }>;

  /**
   * The app's bot user as a Git identity: `<slug>[bot]` and its noreply
   * email (`<id>+<slug>[bot]@users.noreply.<host>`), which GitHub shows as
   * the app.
   */
  abstract botIdentity(): Promise<{ name: string; email: string }>;

  /**
   * `login`'s role on the repository (docs/git.md, Untrusted input):
   * GitHub's collaborator permission, as an installation; `none` for
   * someone without access.
   */
  abstract repositoryPermission(
    installationId: string,
    repository: string,
    login: string,
  ): Promise<RepositoryPermission>;

  /**
   * Every file (blob) of the repository at the head of `branch`, with its
   * blob SHA and size; null when the branch doesn't exist (an empty
   * repository). Read with a read-only token narrowed to the repository.
   */
  abstract files(
    installationId: string,
    repository: GitHubRepositoryRef,
    branch: string,
  ): Promise<GitHubFileTree | null>;

  /**
   * A blob's bytes, or null when the repository has no such blob. Refuses
   * one larger than `maxBytes` (`RepositoryBlobTooLargeError`).
   */
  abstract blob(
    installationId: string,
    repository: GitHubRepositoryRef,
    sha: string,
    maxBytes: number,
  ): Promise<Uint8Array | null>;

  /** Whether `signature` (`X-Hub-Signature-256`) is the app's for `body`. */
  abstract verifyWebhook(body: Buffer, signature: string): Promise<boolean>;
}

/** GitHub (or the app's secrets in OpenBao) can't be reached: 503. */
export class GitHubUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(`GitHub can't be reached right now (${reason}). Try again.`);
  }
}

/** No GitHub App configured for this Aether-os: 503. */
export class GitHubNotConfiguredError extends ServiceUnavailableException {
  constructor() {
    super('GitHub is not configured for this Aether-os (no GitHub App).');
  }
}

/** A blob larger than Proxenos hands out: 409. */
export class RepositoryBlobTooLargeError extends DomainError {
  constructor(sha: string, maxBytes: number) {
    super(
      `Blob ${sha} is larger than ${maxBytes} bytes, the most Proxenos reads.`,
      'REPOSITORY_BLOB_TOO_LARGE',
    );
  }
}

/** A repository with that name exists in the organization already: 409. */
export class RepositoryNameTakenError extends DomainError {
  constructor(fullName: string) {
    super(
      `GitHub has a repository ${fullName} already: choose another name.`,
      'REPOSITORY_NAME_TAKEN',
    );
  }
}

/** The GitHub App wasn't granted what this needs (e.g. `administration: write`): 409. */
export class GitHubPermissionMissingError extends DomainError {
  constructor(what: string) {
    super(
      `The GitHub App may not ${what}: grant it the permission on GitHub (the app's settings), then accept it on the installation.`,
      'GITHUB_PERMISSION_MISSING',
    );
  }
}
