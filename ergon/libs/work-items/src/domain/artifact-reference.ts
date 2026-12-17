/**
 * Where a work artifact lives (ergon/CLAUDE.md, WorkArtifact), checked and
 * reduced to one key, so the same file, pull request, knowledge item,
 * Hephaestus artifact or URL is one artifact in an organization however
 * often it's linked.
 */

export type ArtifactKind =
  'file' | 'pull_request' | 'knowledge_item' | 'task_artifact' | 'link';

export interface ArtifactReferenceInput {
  kind: ArtifactKind;
  fileId?: string;
  repository?: string;
  number?: number;
  knowledgeItemId?: string;
  taskId?: string;
  artifactId?: string;
  url?: string;
}

export interface ArtifactReference {
  kind: ArtifactKind;
  externalKey: string;
  fileId: string | null;
  repository: string | null;
  number: number | null;
  knowledgeItemId: string | null;
  taskId: string | null;
  artifactId: string | null;
  url: string | null;
  /** What to call it when no title is given. */
  defaultTitle: string;
}

/** A field that's missing, or given for a kind that doesn't take it. */
export interface ReferenceProblem {
  field: keyof Omit<ArtifactReferenceInput, 'kind'>;
  detail: string;
}

const FIELDS: Record<ArtifactKind, (keyof ArtifactReferenceInput)[]> = {
  file: ['fileId'],
  pull_request: ['repository', 'number'],
  knowledge_item: ['knowledgeItemId'],
  task_artifact: ['taskId', 'artifactId'],
  link: ['url'],
};

const ALL_FIELDS = [
  'fileId',
  'repository',
  'number',
  'knowledgeItemId',
  'taskId',
  'artifactId',
  'url',
] as const;

/** The reference's problems; none means `toReference` can be called. */
export function referenceProblems(
  input: ArtifactReferenceInput,
): ReferenceProblem[] {
  const needed = FIELDS[input.kind];
  const problems: ReferenceProblem[] = [];
  for (const field of ALL_FIELDS) {
    const given = input[field] !== undefined;
    if (needed.includes(field) && !given) {
      problems.push({ field, detail: `Required for a ${input.kind}.` });
    } else if (!needed.includes(field) && given) {
      problems.push({ field, detail: `Not taken by a ${input.kind}.` });
    }
  }
  return problems;
}

/** The checked reference (`referenceProblems` found none). */
export function toReference(input: ArtifactReferenceInput): ArtifactReference {
  const reference: ArtifactReference = {
    kind: input.kind,
    externalKey: '',
    fileId: input.fileId ?? null,
    repository: input.repository ?? null,
    number: input.number ?? null,
    knowledgeItemId: input.knowledgeItemId ?? null,
    taskId: input.taskId ?? null,
    artifactId: input.artifactId ?? null,
    url: input.url ?? null,
    defaultTitle: '',
  };
  switch (input.kind) {
    case 'file':
      reference.externalKey = `file:${input.fileId}`;
      reference.defaultTitle = 'A file';
      break;
    case 'pull_request':
      reference.externalKey = pullRequestKey(input.repository!, input.number!);
      reference.url = `https://github.com/${input.repository}/pull/${input.number}`;
      reference.defaultTitle = `${input.repository}#${input.number}`;
      break;
    case 'knowledge_item':
      reference.externalKey = `knowledge:${input.knowledgeItemId}`;
      reference.defaultTitle = 'A knowledge item';
      break;
    case 'task_artifact':
      reference.externalKey = `hephaestus:${input.artifactId}`;
      reference.defaultTitle = "A task's artifact";
      break;
    case 'link':
      reference.externalKey = `url:${input.url}`;
      reference.defaultTitle = new URL(input.url!).host;
      break;
  }
  return reference;
}

/** GitHub's repository names aren't case-sensitive. */
export function pullRequestKey(repository: string, number: number): string {
  return `github:${repository.toLowerCase()}#${number}`;
}

/** A Hephaestus artifact's title, from its kind (`pull_request` → "Pull request"). */
export function taskArtifactTitle(kind: string): string {
  const words = kind.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "A task's artifact";
}
