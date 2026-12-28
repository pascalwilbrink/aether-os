import type { ApiTypes } from '@agora/core';
import { checkSkillFiles } from '@agora/skills';

type Check = ApiTypes.SkillCandidateCheck;

/** What a revision is checked against besides its files. */
export interface CheckSubject {
  name: string;
  /** A new skill whose name the organization has already. */
  nameTaken: boolean;
  /** The skill it improves is archived. */
  skillArchived: boolean;
}

/** What checking a revision found, and its `SKILL.md`'s description. */
export interface CheckedRevision {
  checks: ApiTypes.SkillCandidateChecks;
  description: string;
  sizeBytes: number;
}

/** Credentials a skill must never carry (as Hephaestus redacts them). */
const SECRETS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{20,}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\b(gh[pousr]|github_pat)_[A-Za-z0-9_]{16,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(password|passwd|secret|api[_-]?key|access[_-]?token)(["']?\s*[:=]\s*["']?)[^\s"',;&<>{}$]{8,}/i,
];

/** The network, which a sandbox may not have (`runtime.networkAccess`). */
const NETWORK = [
  /\b(curl|wget)\s/,
  /\bhttps?:\/\/[^\s)>\]"']+/,
  /\bfetch\(/,
  /\brequests\.(get|post|put|delete)\(/,
];

/** An absolute path outside the sandbox's `/workspace` (and `/tmp`). */
const OUTSIDE_WORKSPACE =
  /(?:^|[\s"'`=(])(\/(?:etc|home|root|usr|var|opt|Users|srv|mnt)\/[^\s"'`)]*)/m;

/** Facts about one project that don't belong in how-to (until evidence says so). */
const PROJECT_FACTS = [
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
];

/**
 * A revision's checks (../../../../docs/skill-evolution.md, Checks): errors
 * end the candidate (`check_failed`), warnings go to the reviewer. Pure.
 */
export function checkRevision(
  files: readonly ApiTypes.SkillFile[],
  subject: CheckSubject,
): CheckedRevision {
  const errors: Check[] = [];
  const warnings: Check[] = [];
  const checked = checkSkillFiles(files, subject.name);
  let description = '';
  let sizeBytes = files.reduce(
    (sum, file) => sum + Buffer.byteLength(file.content, 'utf8'),
    0,
  );
  if ('problem' in checked) {
    errors.push({
      code: 'invalid_folder',
      message: checked.problem,
      path: null,
    });
  } else {
    description = checked.description;
    sizeBytes = checked.sizeBytes;
  }
  if (subject.nameTaken) {
    errors.push({
      code: 'name_taken',
      message: `The organization has a skill named ${subject.name}: propose its next version instead.`,
      path: null,
    });
  }
  if (subject.skillArchived) {
    errors.push({
      code: 'skill_unavailable',
      message: `Skill ${subject.name} is archived.`,
      path: null,
    });
  }
  for (const file of files) {
    const first = (patterns: RegExp[]) =>
      patterns.find((pattern) => pattern.test(file.content));
    if (first(SECRETS)) {
      errors.push({
        code: 'secret',
        message:
          'It looks like a credential: skills are shared, keys belong in OpenBao.',
        path: file.path,
      });
    }
    const network = first(NETWORK);
    if (network) {
      warnings.push({
        code: 'network',
        message: `It reaches the network (${network.exec(file.content)![0].trim()}): a sandbox may have none.`,
        path: file.path,
      });
    }
    const outside = OUTSIDE_WORKSPACE.exec(file.content);
    if (outside) {
      warnings.push({
        code: 'outside_workspace',
        message: `It names ${outside[1]}, outside /workspace.`,
        path: file.path,
      });
    }
    if (first(PROJECT_FACTS)) {
      warnings.push({
        code: 'project_fact',
        message:
          'It names an address or host: project facts belong in Seshat, not in how-to.',
        path: file.path,
      });
    }
  }
  return { checks: { errors, warnings }, description, sizeBytes };
}
