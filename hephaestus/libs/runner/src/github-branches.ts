import { RunnerFailure } from './runner.errors.js';

/** A repository on GitHub, with a token for it (Proxenos). */
export interface GitHubRepository {
  apiUrl: string;
  token: string;
  /** `owner/name`. */
  fullName: string;
}

/** A file on a branch, with the blob SHA that deleting it needs. */
export interface BranchFile {
  content: string;
  sha: string;
}

/**
 * Branches through GitHub's REST API, for runs that push from elsewhere (a
 * Claude Code routine, ../docs/routines.md): a branch's head, a file on it,
 * and removing that file with a commit. Throws `RunnerFailure`: refused
 * access isn't retried, anything else is.
 */
export class GitHubBranches {
  constructor(private readonly timeoutMs = 10_000) {}

  /** The branch's head commit; null when there's no such branch. */
  async head(repo: GitHubRepository, branch: string): Promise<string | null> {
    const response = await this.call(
      repo,
      'GET',
      `repos/${repo.fullName}/git/ref/heads/${encodeBranch(branch)}`,
    );
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw await failure(response, `reading ${branch}`);
    }
    const { object } = (await response.json()) as { object: { sha: string } };
    return object.sha;
  }

  /** A file on the branch; null when it isn't there. */
  async read(
    repo: GitHubRepository,
    branch: string,
    path: string,
  ): Promise<BranchFile | null> {
    const response = await this.call(
      repo,
      'GET',
      `repos/${repo.fullName}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    );
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw await failure(response, `reading ${path} on ${branch}`);
    }
    const file = (await response.json()) as {
      type?: string;
      content?: string;
      sha: string;
    };
    if (file.type !== 'file' || typeof file.content !== 'string') {
      return null;
    }
    return {
      content: Buffer.from(file.content, 'base64').toString('utf8'),
      sha: file.sha,
    };
  }

  /** Removes the file with a commit on the branch. */
  async remove(
    repo: GitHubRepository,
    branch: string,
    path: string,
    sha: string,
    message: string,
  ): Promise<void> {
    const response = await this.call(
      repo,
      'DELETE',
      `repos/${repo.fullName}/contents/${path}`,
      { message, sha, branch },
    );
    if (!response.ok && response.status !== 404) {
      throw await failure(response, `removing ${path} from ${branch}`);
    }
  }

  private async call(
    repo: GitHubRepository,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const base = repo.apiUrl.endsWith('/') ? repo.apiUrl : `${repo.apiUrl}/`;
    try {
      return await fetch(new URL(path, base), {
        method,
        headers: {
          authorization: `Bearer ${repo.token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'aether-os-hephaestus',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new RunnerFailure(
        `GitHub could not be reached: ${error instanceof Error ? error.message : String(error)}`,
        'infrastructure',
      );
    }
  }
}

function encodeBranch(branch: string): string {
  return branch.split('/').map(encodeURIComponent).join('/');
}

async function failure(
  response: Response,
  what: string,
): Promise<RunnerFailure> {
  const { message } = ((await response.json().catch(() => ({}))) ?? {}) as {
    message?: string;
  };
  const detail = `${response.status}${message ? `: ${message}` : ''}`;
  return response.status === 401 || response.status === 403
    ? new RunnerFailure(`GitHub refused ${what} (${detail})`, 'access_denied')
    : new RunnerFailure(`GitHub failed ${what} (${detail})`, 'infrastructure');
}
