import type { ApiTypes } from '@hephaestus/core';

export type TemplateContent = ApiTypes.TaskTemplateContent;
export type EffectiveTemplate = ApiTypes.EffectiveTaskTemplate;

/** `{{name}}`, with optional spaces inside the braces. */
const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** Why a template version (or the inputs for one) isn't usable. */
export class TemplateProblem extends Error {}

/**
 * A version's effective content: what a task from it gets. Without
 * `extends`, its own content, which must be complete. With it, built on the
 * organization template's effective content: its own title and agent if
 * given, its description and expected outcome appended, inputs,
 * requirements, constraints, deliverables and criteria only added (a name
 * or key twice is a problem: a project can't redefine the organization's),
 * review kinds added. Placeholders must name declared inputs.
 */
export function effectiveTemplate(
  content: TemplateContent,
  base?: EffectiveTemplate,
): EffectiveTemplate {
  const title = content.title ?? base?.title;
  const description = appended(base?.description, content.instructions);
  const expectedOutcome =
    appended(base?.expectedOutcome ?? undefined, content.expectedOutcome) ??
    null;
  const agentId = content.agentId ?? base?.agentId;
  if (!title || !description || !agentId) {
    throw new TemplateProblem(
      'A template needs a title, a description and an agent (its own, or from the template it extends)',
    );
  }
  const requirements = [
    ...(base?.requirements ?? []),
    ...(content.requirements ?? []),
  ];
  const constraints = [
    ...(base?.constraints ?? []),
    ...(content.constraints ?? []),
  ];
  const duplicateItem = firstDuplicate(
    [...requirements, ...constraints].map((item) => item.key),
  );
  if (duplicateItem) {
    throw new TemplateProblem(
      `The requirement or constraint ${duplicateItem} is defined twice`,
    );
  }
  const deliverables = [
    ...(base?.deliverables ?? []),
    ...(content.deliverables ?? []),
  ];
  const duplicateDeliverable = firstDuplicate(deliverables.map((d) => d.key));
  if (duplicateDeliverable) {
    throw new TemplateProblem(
      `The deliverable ${duplicateDeliverable} is defined twice`,
    );
  }
  if (deliverables.filter((d) => d.primary).length > 1) {
    throw new TemplateProblem('At most one deliverable is the primary one');
  }

  const inputs = [
    ...(base?.inputs ?? []),
    ...(content.inputs ?? []).map((input) => ({
      ...input,
      required: input.required ?? true,
      type: input.type ?? ('text' as const),
    })),
  ];
  const duplicateInput = firstDuplicate(inputs.map((input) => input.name));
  if (duplicateInput) {
    throw new TemplateProblem(`The input ${duplicateInput} is declared twice`);
  }
  if (inputs.filter((input) => input.type === 'spec').length > 1) {
    throw new TemplateProblem(
      'A template has at most one spec input: a task implements one spec',
    );
  }
  const acceptanceCriteria = [
    ...(base?.acceptanceCriteria ?? []),
    ...(content.acceptanceCriteria ?? []),
  ];
  const duplicateKey = firstDuplicate(acceptanceCriteria.map((c) => c.key));
  if (duplicateKey) {
    throw new TemplateProblem(
      `The acceptance criterion ${duplicateKey} is defined twice`,
    );
  }

  // One scaffold (../docs/archeion.md): the project's or the one it extends.
  if (content.scaffold && base?.scaffold) {
    throw new TemplateProblem(
      'The template it extends has a scaffold already: a project template can’t name another',
    );
  }
  const scaffold = content.scaffold ?? base?.scaffold ?? null;

  const declared = new Set(inputs.map((input) => input.name));
  const typed = new Map(
    inputs
      .filter((input) => (input.type ?? 'text') !== 'text')
      .map((input) => [input.name, input.type]),
  );
  const undeclared = [
    title,
    ...(scaffold ? scaffoldTexts(scaffold) : []),
    ...textsOf({
      description,
      expectedOutcome,
      requirements,
      constraints,
      deliverables,
    }),
  ].flatMap(placeholdersIn);
  const notText = [...new Set(undeclared.filter((name) => typed.has(name)))];
  if (notText.length > 0) {
    throw new TemplateProblem(
      `Only text inputs are placeholders: ${notText.map((name) => `${name} is a ${typed.get(name)} input`).join(', ')}`,
    );
  }
  const missingInputs = undeclared.filter((name) => !declared.has(name));
  if (missingInputs.length > 0) {
    throw new TemplateProblem(
      `Placeholders without an input: ${[...new Set(missingInputs)].join(', ')}`,
    );
  }

  // Knowledge every task from it pins: the organization's, then the project's.
  const context = [...(base?.context ?? []), ...(content.context ?? [])].filter(
    (entry, i, all) => all.findIndex((e) => e.itemId === entry.itemId) === i,
  );

  return {
    title,
    description,
    instructions: description,
    context,
    requirements,
    expectedOutcome,
    constraints,
    deliverables,
    agentId,
    inputs,
    acceptanceCriteria,
    review: {
      artifactKinds: [
        ...new Set([
          ...(base?.review.artifactKinds ?? []),
          ...(content.review?.artifactKinds ?? []),
        ]),
      ],
      agent: content.review?.agent ?? base?.review.agent ?? null,
    },
    scaffold,
  };
}

/** A task's brief from a template, its inputs filled in. */
export type RenderedTemplate = Pick<
  ApiTypes.CreateTaskRequest,
  | 'title'
  | 'description'
  | 'requirements'
  | 'expectedOutcome'
  | 'constraints'
  | 'deliverables'
  | 'scaffold'
  | 'inputArtifacts'
  | 'inputFiles'
  | 'context'
  | 'spec'
>;

/** `TemplateInput.type`: what an input's value is. */
export type TemplateInputType = NonNullable<ApiTypes.TemplateInput['type']>;

/** A UUID, as the contract's `format: uuid`. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The task fields a template's typed inputs give (`TemplateInput.type`):
 * each value an ID, added to the task's inputs, pinned knowledge or spec.
 */
function typedFields(
  inputs: readonly ApiTypes.TemplateInput[],
  values: Record<string, string>,
): Pick<
  RenderedTemplate,
  'inputArtifacts' | 'inputFiles' | 'context' | 'spec'
> {
  const fields: Pick<
    RenderedTemplate,
    'inputArtifacts' | 'inputFiles' | 'context' | 'spec'
  > = {};
  const invalid: string[] = [];
  for (const input of inputs) {
    const type = input.type ?? 'text';
    const value = values[input.name]?.trim();
    if (type === 'text' || !value) continue;
    if (!UUID.test(value)) {
      invalid.push(input.name);
      continue;
    }
    if (type === 'artifact') {
      (fields.inputArtifacts ??= []).push({ artifactId: value });
    } else if (type === 'file') {
      (fields.inputFiles ??= []).push({ fileId: value });
    } else if (type === 'knowledge') {
      (fields.context ??= []).push({ kind: 'knowledge', itemId: value });
    } else {
      fields.spec = { artifactId: value };
    }
  }
  if (invalid.length > 0) {
    throw new TemplateProblem(
      `These inputs take an ID (a UUID): ${invalid.join(', ')}`,
    );
  }
  return fields;
}

/**
 * The title and the text fields (description, expected outcome, the
 * descriptions of requirements, constraints and deliverables) with the
 * inputs filled in. Every required input needs a value, and only declared
 * inputs are accepted; an optional input left out becomes empty text.
 */
export function render(
  template: EffectiveTemplate,
  values: Record<string, string>,
): RenderedTemplate {
  const declared = new Map(template.inputs.map((input) => [input.name, input]));
  const unknown = Object.keys(values).filter((name) => !declared.has(name));
  if (unknown.length > 0) {
    throw new TemplateProblem(`Unknown inputs: ${unknown.join(', ')}`);
  }
  const missing = template.inputs
    .filter((input) => input.required !== false && !values[input.name])
    .map((input) => input.name);
  if (missing.length > 0) {
    throw new TemplateProblem(`Missing inputs: ${missing.join(', ')}`);
  }
  const typed = typedFields(template.inputs, values);
  const fill = (text: string) =>
    text.replace(PLACEHOLDER, (_, name: string) =>
      (declared.get(name)?.type ?? 'text') === 'text'
        ? (values[name] ?? '')
        : '',
    );
  const title = fill(template.title).trim();
  if (!title || title.length > 200) {
    throw new TemplateProblem(
      'The title with its inputs filled in must be 1 to 200 characters',
    );
  }
  const items = (list: ApiTypes.TaskItem[]) =>
    list.map((item) => ({ ...item, description: fill(item.description) }));
  return {
    title,
    description: fill(template.description),
    requirements: items(template.requirements),
    ...(template.expectedOutcome
      ? { expectedOutcome: fill(template.expectedOutcome) }
      : {}),
    constraints: items(template.constraints),
    deliverables: template.deliverables.map((deliverable) => ({
      ...deliverable,
      description: fill(deliverable.description),
    })),
    ...(template.scaffold
      ? { scaffold: fillScaffold(template.scaffold, fill) }
      : {}),
    ...typed,
  };
}

/** A scaffold's text: its `path` and every string in its parameters. */
function scaffoldTexts(scaffold: ApiTypes.TemplateScaffold): string[] {
  const strings: string[] = scaffold.path ? [scaffold.path] : [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  walk(scaffold.parameters ?? {});
  return strings;
}

/** The scaffold with its placeholders filled in (strings stay strings). */
function fillScaffold(
  scaffold: ApiTypes.TemplateScaffold,
  fill: (text: string) => string,
): ApiTypes.TaskScaffoldRequest {
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return fill(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, walk(item)]),
      );
    }
    return value;
  };
  const path = scaffold.path ? fill(scaffold.path) : undefined;
  if (path !== undefined && !SCAFFOLD_PATH.test(path)) {
    throw new TemplateProblem(
      `The scaffold's path with its inputs filled in (${path}) must be a relative path without ..`,
    );
  }
  return {
    ...scaffold,
    ...(scaffold.parameters
      ? { parameters: walk(scaffold.parameters) as Record<string, unknown> }
      : {}),
    ...(path ? { path } : {}),
  };
}

/** `TaskScaffoldRequest.path`'s pattern in the contract. */
const SCAFFOLD_PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._/-]{1,200}$/;

/** `second` after `first`, as paragraphs; whichever is given alone. */
function appended(
  first: string | undefined,
  second: string | undefined,
): string | undefined {
  return first && second ? `${first}\n\n${second}` : (second ?? first);
}

/** The text fields placeholders may be in. */
function textsOf(brief: {
  description: string;
  expectedOutcome: string | null;
  requirements: ApiTypes.TaskItem[];
  constraints: ApiTypes.TaskItem[];
  deliverables: ApiTypes.TaskDeliverable[];
}): string[] {
  return [
    brief.description,
    brief.expectedOutcome ?? '',
    ...brief.requirements.map((item) => item.description),
    ...brief.constraints.map((item) => item.description),
    ...brief.deliverables.map((item) => item.description),
  ];
}

function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]);
}

function firstDuplicate(values: string[]): string | undefined {
  return values.find((value, i) => values.indexOf(value) !== i);
}
