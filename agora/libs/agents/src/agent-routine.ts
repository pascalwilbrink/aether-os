import type { ApiTypes } from '@agora/core';

/** Who is creating the version. */
export interface VersionAuthor {
  sub: string;
  subType: 'user' | 'service_account' | 'service';
}

/**
 * What's wrong with a version's routine settings (../../docs/routines.md),
 * every problem at once; empty when nothing is. A `routine` version runs on
 * its owner's Claude subscription, so its author must be that person, and it
 * has no tools or skills of Hephaestus's, nor a sandbox to run in. Its
 * policy pin applies to what's sent and reported, and its sandbox settings
 * (image, sizes, network) to the sandbox its `command` checks run in.
 */
export function routineProblems(
  version: Pick<
    ApiTypes.CreateAgentVersionRequest,
    'runtime' | 'tools' | 'skills' | 'policySetVersionId'
  >,
  author: VersionAuthor,
): string[] {
  const { runtime } = version;
  if (runtime.engine !== 'routine') {
    return runtime.routine
      ? ['runtime.routine goes only with runtime.engine "routine"']
      : [];
  }
  const problems: string[] = [];
  if (!runtime.routine) {
    problems.push('A routine version names its routine (runtime.routine)');
  } else if (
    author.subType !== 'user' ||
    runtime.routine.ownerUserId !== author.sub
  ) {
    problems.push(
      "A routine runs on its owner's Claude subscription: only its owner creates a version with it (runtime.routine.ownerUserId is the author)",
    );
  }
  if (version.tools.some((tool) => tool.enabled)) {
    problems.push('A routine version has no tools: its routine has its own');
  }
  if (version.skills.some((skill) => skill.enabled)) {
    problems.push('A routine version has no skills');
  }
  if (runtime.sandboxRequired) {
    problems.push(
      "A routine version runs in Anthropic's cloud, not in a sandbox (runtime.sandboxRequired); its command checks get a sandbox of their own",
    );
  }
  return problems;
}
