/**
 * The worker thread templates are rendered in (`../../docs/archeion.md`,
 * Rendering). Packages are untrusted input, so what a template reaches is
 * kept small: Handlebars compiled `strict` and `knownHelpersOnly`, no HTML
 * escaping (files aren't HTML), prototype access off (Handlebars's
 * default), Archeion's own helpers only, the package's own partials only and
 * never by a dynamic name, no decorators but `inline`. The context is the
 * parameters handed in and nothing else. The thread runs with a small heap
 * and is terminated by `Renderer` when one template takes too long.
 *
 * Self-contained on purpose (no relative imports, nothing Node can't strip
 * the types of), so it runs from source in tests and from dist in the app.
 */
import { parentPort } from 'node:worker_threads';

import Handlebars from 'handlebars';
import { stringify } from 'yaml';

export interface WorkerItem {
  /** Names it in errors: the template's file, or a dependency's field. */
  name: string;
  template: string;
  context: unknown;
  /** An `each` file's item position, as `@index`. */
  index?: number;
}

export interface WorkerJob {
  type: 'job';
  id: number;
  /** The package's partials, by name (`header`, `php/doc-block`). */
  partials: Record<string, string>;
  /** The key path `ref` resolves relative to (`app.`); empty at the root. */
  refBase: string;
  /** The whole model, as `@root`. */
  root: unknown;
  items: WorkerItem[];
  /** Characters one item may render. */
  maxOutput: number;
}

export type WorkerResult = { text: string } | { error: string };

export type WorkerMessage =
  | { type: 'start'; id: number; item: number }
  | { type: 'done'; id: number; results: WorkerResult[] };

type Options = { hash?: Record<string, unknown> };

/** The last argument a helper gets is Handlebars's options; the rest are the template's. */
function args(values: unknown[]): unknown[] {
  return values.slice(0, -1);
}

/** Text of a value: strings as they are, other scalars printed, anything else as JSON. */
function str(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return JSON.stringify(value);
}

function words(value: unknown): string[] {
  return str(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '');
}

const capital = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

const empty = (value: unknown) =>
  value === undefined || value === null || value === '';

/** Archeion's helpers: the only ones a template may call. */
function helpers(
  refBase: string,
): Record<string, (...values: unknown[]) => unknown> {
  return {
    eq: (...v) => args(v)[0] === args(v)[1],
    ne: (...v) => args(v)[0] !== args(v)[1],
    and: (...v) => args(v).every(Boolean),
    or: (...v) => args(v).some(Boolean),
    not: (...v) => !args(v)[0],
    default: (...v) => {
      const [value, fallback] = args(v);
      return empty(value) ? fallback : value;
    },
    json: (...v) => {
      const [value, indent] = args(v);
      return JSON.stringify(
        value ?? null,
        null,
        typeof indent === 'number' ? indent : undefined,
      );
    },
    yaml: (...v) => stringify(args(v)[0] ?? null).replace(/\n$/, ''),
    kebab: (...v) =>
      words(args(v)[0])
        .map((w) => w.toLowerCase())
        .join('-'),
    snake: (...v) =>
      words(args(v)[0])
        .map((w) => w.toLowerCase())
        .join('_'),
    camel: (...v) =>
      words(args(v)[0])
        .map((w, i) => (i === 0 ? w.toLowerCase() : capital(w)))
        .join(''),
    pascal: (...v) => words(args(v)[0]).map(capital).join(''),
    upper: (...v) => str(args(v)[0]).toUpperCase(),
    lower: (...v) => str(args(v)[0]).toLowerCase(),
    indent: (...v) => {
      const [width, text] = args(v);
      const pad = ' '.repeat(Math.max(0, Math.min(Number(width) || 0, 64)));
      return str(text)
        .split('\n')
        .map((line) => (line === '' ? line : pad + line))
        .join('\n');
    },
    join: (...v) => {
      const [list, separator] = args(v);
      if (!Array.isArray(list)) throw new Error('join needs a list.');
      return list
        .map(str)
        .join(typeof separator === 'string' ? separator : ', ');
    },
    /**
     * Another step's result, for whoever applies the plan to fill in:
     * `{{ref "team" "id"}}` → `$ref:steps.<base>team.id`.
     */
    ref: (...v) => {
      const [key, field] = args(v);
      if (
        typeof key !== 'string' ||
        !/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/.test(key)
      ) {
        throw new Error('ref needs a dependency key ("team", "app.lead").');
      }
      if (typeof field !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(field)) {
        throw new Error('ref needs a field of the step\'s result ("id").');
      }
      return `$ref:steps.${refBase}${key}.${field}`;
    },
  };
}

const KNOWN = Object.fromEntries(
  [...Object.keys(helpers('')), 'if', 'unless', 'each', 'with', 'lookup'].map(
    (name) => [name, true],
  ),
);
// `log` writes to the console: not for packages.
KNOWN.log = false;

type Node = { type: string; [key: string]: unknown };

/** Refuses what the compile options don't: dynamic partial names and decorators other than `inline`. */
function checkTemplate(template: string): void {
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const n = node as Node;
    if (n.type === 'PartialStatement' || n.type === 'PartialBlockStatement') {
      const name = n.name as Node;
      if (name.type === 'SubExpression') {
        throw new Error(
          `Partials are named, never computed (line ${line(n)}).`,
        );
      }
    }
    if (n.type === 'Decorator' || n.type === 'DecoratorBlock') {
      const path = n.path as Node & { original?: unknown };
      if (path.original !== 'inline') {
        throw new Error(
          `Only the inline decorator is allowed (line ${line(n)}).`,
        );
      }
    }
    for (const [key, value] of Object.entries(n)) {
      if (key !== 'loc') visit(value);
    }
  };
  visit(Handlebars.parse(template));
}

function line(node: Node): string {
  const loc = node.loc as { start?: { line?: number } } | undefined;
  return String(loc?.start?.line ?? '?');
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .replace(/ in \[object Object\]/g, '')
    .replace(/\n+/g, ' ')
    .slice(0, 2000);
}

function run(job: WorkerJob): WorkerResult[] {
  const env = Handlebars.create();
  env.unregisterHelper('log');
  for (const [name, fn] of Object.entries(helpers(job.refBase))) {
    env.registerHelper(name, fn as Handlebars.HelperDelegate);
  }
  const compile = (template: string) =>
    env.compile(template, {
      strict: true,
      knownHelpersOnly: true,
      knownHelpers: KNOWN,
      noEscape: true,
    });
  for (const [name, template] of Object.entries(job.partials)) {
    try {
      checkTemplate(template);
      env.registerPartial(name, compile(template));
    } catch (error) {
      // Only an error for the templates that use it.
      const reason = message(error);
      env.registerPartial(name, (() => {
        throw new Error(`The partial ${name} doesn't compile: ${reason}`);
      }) as Handlebars.TemplateDelegate);
    }
  }
  const compiled = new Map<string, Handlebars.TemplateDelegate>();
  return job.items.map((item, index) => {
    parentPort?.postMessage({
      type: 'start',
      id: job.id,
      item: index,
    } satisfies WorkerMessage);
    try {
      let template = compiled.get(item.template);
      if (!template) {
        checkTemplate(item.template);
        template = compile(item.template);
        compiled.set(item.template, template);
      }
      const data: Record<string, unknown> = { root: job.root };
      if (item.index !== undefined) {
        data.index = item.index;
        data.first = item.index === 0;
      }
      const text = template(item.context, { data } as Options & {
        data: unknown;
      });
      if (text.length > job.maxOutput) {
        throw new Error(`It renders more than ${job.maxOutput} characters.`);
      }
      return { text };
    } catch (error) {
      return { error: message(error) };
    }
  });
}

parentPort?.on('message', (job: WorkerJob) => {
  parentPort?.postMessage({
    type: 'done',
    id: job.id,
    results: run(job),
  } satisfies WorkerMessage);
});
