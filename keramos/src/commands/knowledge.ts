import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { Command } from 'commander';
import type { KnowledgeType } from '../clients/seshat/index.js';
import { requireProject } from '../context.js';
import { KeramosError, UsageError } from '../errors.js';
import { organizationToken, resolveProject } from '../projects.js';
import { action, type Deps, type Run } from './run.js';

const TYPES: readonly KnowledgeType[] = [
  'document',
  'decision',
  'fact',
  'convention',
  'architecture',
  'lesson',
];

/** The context's organization and project, with the organization's token. */
async function where(run: Run) {
  const project = await resolveProject(run, requireProject(run.context));
  const { organizationId, token } = await organizationToken(run);
  return { organizationId, project, token };
}

async function search(run: Run, words: string[] | string): Promise<void> {
  const { output, options } = run;
  const query = [words].flat().join(' ').trim();
  if (!query) throw new UsageError('Nothing to search for.');
  const types = [(options.type as string[] | undefined) ?? []].flat();
  const unknown = types.filter((t) => !TYPES.includes(t as KnowledgeType));
  if (unknown.length)
    throw new UsageError(
      `No knowledge type ${unknown.map((t) => `"${t}"`).join(', ')}.`,
      `The types: ${TYPES.join(', ')}.`,
    );
  const limit = options.limit === undefined ? undefined : Number(options.limit);
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
    throw new UsageError('`--limit` is a whole number above 0.');
  const { organizationId, project, token } = await where(run);
  const found = await run.seshat().search(token, organizationId, project.id, {
    query,
    ...(types.length ? { types: types as KnowledgeType[] } : {}),
    ...(options.proposed ? { includeProposed: true } : {}),
    ...(limit ? { limit } : {}),
  });
  output.result(found, () =>
    [
      ...(found.results.length
        ? found.results.map(({ item, passage, matchedBy }) =>
            [
              `${item.title} (${item.type}, ${item.status}, version ${item.version}; ${matchedBy.join(' and ')})`,
              `  ${item.id}`,
              ...passage
                .trim()
                .split('\n')
                .map((line) => `  > ${line}`),
            ].join('\n'),
          )
        : [`Nothing in ${project.slug}'s knowledge matches.`]),
      ...(found.semantic
        ? []
        : [
            "Searched by keywords only: Seshat couldn't embed the query (no model key for embeddings?).",
          ]),
    ].join('\n\n'),
  );
}

/** What Seshat reads (its document types), by extension; anything else is kept, not indexed. */
const CONTENT_TYPES: Record<string, string> = {
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.pdf': 'application/pdf',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/** The same error, saying the file is in Loculus already (a retry uploads it again). */
function afterUpload(error: unknown, fileId: string): unknown {
  if (!(error instanceof KeramosError)) return error;
  const next = new KeramosError(
    error.message,
    error.exitCode,
    [`The file was uploaded to Loculus (${fileId}).`, error.hint]
      .filter(Boolean)
      .join(' '),
  );
  next.problem = error.problem;
  return next;
}

async function ingest(run: Run, path: string): Promise<void> {
  const { output, options } = run;
  const full = resolve(run.deps.cwd, path);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    if (!statSync(full).isFile()) throw new Error('not a file');
    bytes = new Uint8Array(readFileSync(full));
  } catch (error) {
    throw new UsageError(
      `Can't read ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const contentType =
    (options.contentType as string | undefined) ??
    CONTENT_TYPES[extname(full).toLowerCase()] ??
    'application/octet-stream';
  const tags = [(options.tag as string[] | undefined) ?? []].flat();
  const { organizationId, project, token } = await where(run);

  // Loculus's signed upload (../docs/files.md), then Seshat's document.
  const loculus = run.loculus();
  const declared = await loculus.createFile(token, organizationId, project.id, {
    fileName: basename(full),
    contentType,
    sizeBytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  await loculus.upload(declared.upload, bytes);
  const file = await loculus.completeFile(
    token,
    organizationId,
    project.id,
    declared.file.id,
  );
  let item;
  try {
    item = await run
      .seshat()
      .createDocument(token, organizationId, project.id, {
        fileId: file.id,
        ...(options.title ? { title: options.title as string } : {}),
        ...(tags.length ? { tags } : {}),
      });
  } catch (error) {
    throw afterUpload(error, file.id);
  }
  const indexing = item.document?.indexing.status;
  output.result(item, () =>
    [
      `Added ${file.fileName} to ${project.slug}'s knowledge as ${item.title} (${item.id}).`,
      indexing === 'unsupported'
        ? `Seshat keeps it but can't read ${contentType}: it won't be found by search.`
        : `Seshat indexes it in the background (${indexing ?? 'pending'}); \`keramos knowledge search\` finds it once it's indexed.`,
    ].join('\n'),
  );
}

export function knowledgeCommand(deps: Deps): Command {
  const knowledge = new Command('knowledge').description(
    "The project's knowledge in Seshat",
  );

  knowledge
    .command('search')
    .description(
      "Search the current project's knowledge, by keywords and meaning (remote)",
    )
    .argument('<query...>', 'what to look for')
    .option('--type <type...>', `only these types (${TYPES.join(', ')})`)
    .option('--proposed', 'proposals waiting for a person too')
    .option('--limit <n>', 'at most this many results')
    .addHelpText(
      'after',
      '\nExamples:\n  keramos knowledge search how do we deploy\n  keramos knowledge search --type decision convention -- database migrations',
    )
    .action(action(deps, search));

  knowledge
    .command('ingest')
    .description(
      "Upload a document to the current project's knowledge: Loculus keeps it, Seshat indexes it (remote)",
    )
    .argument('<file>', 'Markdown, text, CSV, JSON, HTML, PDF or Word')
    .option('--title <title>', "its title (the file's name by default)")
    .option('--tag <tag...>', 'tags to find it by')
    .option(
      '--content-type <type>',
      'its media type, when the extension says nothing',
    )
    .addHelpText(
      'after',
      '\nExamples:\n  keramos knowledge ingest docs/architecture.md\n  keramos knowledge ingest runbook.pdf --title "On-call runbook" --tag ops',
    )
    .action(action(deps, ingest));

  return knowledge;
}
