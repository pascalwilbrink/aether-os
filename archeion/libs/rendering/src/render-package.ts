import { parseDocument } from 'yaml';

import { OWNER_REQUESTS, type ApiTypes } from '@archeion/core';
import {
  directoryPrefix,
  pathProblem,
  textOf,
  valueAt,
  type PackageCheck,
  type PackageProblem,
} from '@archeion/packages';

import { conflictMode } from './globs.js';
import type { RenderItem, Renderer } from './renderer.js';

/** A file a package renders (or copies), where it's written. */
export interface RenderedFile {
  /** Relative to where the composition is written (the node's base and its own path). */
  path: string;
  bytes: Uint8Array;
  conflicts: ApiTypes.ConflictMode;
  /** The node it came from (its key path; empty for the root). */
  origin: string;
}

/** The request a resource template renders, for the service that owns it. */
export interface RenderedResource {
  key: string;
  origin: string;
  service: ApiTypes.ResourceService;
  type: string;
  request: Record<string, unknown>;
}

/** Where a package is rendered in a composition. */
export interface RenderPlace {
  /** The node's key path (`app.lead`), naming problems and outputs. */
  origin: string;
  /** The directory its files are written under (`app/`), or empty. */
  base: string;
  /** What `ref` resolves against: the key path of the kit it's in (`app.`), or empty. */
  refBase: string;
}

/** `app.lead:templates/x.hbs`, or `templates/x.hbs` at the root. */
export function where(origin: string, at: string): string {
  return origin === '' ? at : `${origin}:${at}`;
}

const RENDERED = /\.hbs$/;

/** The package's partials by name: `partials/php/doc.hbs` is `php/doc`. */
function partialsOf(check: PackageCheck, directory: string | undefined) {
  const partials: Record<string, string> = {};
  const prefix = directory ? directoryPrefix(directory) : null;
  if (!prefix) return partials;
  for (const [path, bytes] of check.contents) {
    if (!path.startsWith(prefix) || !RENDERED.test(path)) continue;
    partials[path.slice(prefix.length).replace(RENDERED, '')] =
      textOf(bytes) ?? '';
  }
  return partials;
}

interface Unit {
  source: string;
  outPath: string;
  context: unknown;
  index?: number;
  text: string | null;
  bytes: Uint8Array;
}

/**
 * A file template's (or a kit's own) files with these parameters: each file
 * under `source` rendered (`.hbs`, the suffix dropped) or copied, its path a
 * template too; `entries` render a file once per item of a list (`each`),
 * with part of the model (`context`), or only when a boolean is true
 * (`when`, read from the root); `assets` copied as they are. Every problem
 * is returned, `RENDER_FAILED`'s.
 */
export async function renderFiles(
  renderer: Renderer,
  check: PackageCheck,
  parameters: Record<string, unknown>,
  place: RenderPlace,
): Promise<{ files: RenderedFile[]; problems: PackageProblem[] }> {
  const spec = check.manifest?.spec.files;
  const problems: PackageProblem[] = [];
  if (!spec) return { files: [], problems };
  const source = directoryPrefix(spec.source) ?? '';
  const entries = new Map(
    (spec.entries ?? []).map((entry) => [entry.source, entry]),
  );

  const units: Unit[] = [];
  for (const [path, bytes] of [...check.contents].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!path.startsWith(source)) continue;
    const relative = path.slice(source.length);
    const entry = entries.get(relative);
    if (entry?.when !== undefined && valueAt(parameters, entry.when) !== true) {
      continue;
    }
    const rendered = RENDERED.test(relative);
    let text: string | null = null;
    if (rendered) {
      text = textOf(bytes);
      if (text === null) {
        problems.push({
          path: where(place.origin, path),
          message: "The file isn't UTF-8 text, so it can't be rendered.",
        });
        continue;
      }
    }
    const outPath = rendered ? relative.replace(RENDERED, '') : relative;
    const contexts: { context: unknown; index?: number }[] = [];
    if (entry?.each !== undefined) {
      const list = valueAt(parameters, entry.each);
      if (list !== undefined && !Array.isArray(list)) {
        problems.push({
          path: where(place.origin, path),
          message: `each: ${entry.each} isn't a list in the parameters.`,
        });
        continue;
      }
      (list ?? []).forEach((item, index) =>
        contexts.push({ context: item, index }),
      );
    } else if (entry?.context !== undefined) {
      const part = valueAt(parameters, entry.context);
      if (part === undefined) {
        problems.push({
          path: where(place.origin, path),
          message: `context: ${entry.context} isn't in the parameters.`,
        });
        continue;
      }
      contexts.push({ context: part });
    } else {
      contexts.push({ context: parameters });
    }
    for (const { context, index } of contexts) {
      units.push({ source: path, outPath, context, index, text, bytes });
    }
  }

  // Paths with `{{` and file contents, rendered in one job.
  const items: RenderItem[] = [];
  const slots: { path?: number; text?: number }[] = units.map((unit) => {
    const slot: { path?: number; text?: number } = {};
    if (unit.outPath.includes('{{')) {
      slot.path = items.length;
      items.push({
        name: `${unit.source} (its path)`,
        template: unit.outPath,
        context: unit.context,
        index: unit.index,
      });
    }
    if (unit.text !== null) {
      slot.text = items.length;
      items.push({
        name: unit.source,
        template: unit.text,
        context: unit.context,
        index: unit.index,
      });
    }
    return slot;
  });
  const results = await renderer.render({
    partials: partialsOf(check, spec.partials),
    refBase: place.refBase,
    root: parameters,
    items,
  });

  const files: RenderedFile[] = [];
  units.forEach((unit, i) => {
    const slot = slots[i];
    let outPath = unit.outPath;
    let ok = true;
    if (slot.path !== undefined) {
      const result = results[slot.path];
      if ('error' in result) {
        problems.push({
          path: where(place.origin, unit.source),
          message: `Its path: ${result.error}`,
        });
        ok = false;
      } else {
        outPath = result.text;
      }
    }
    let bytes = unit.bytes;
    if (slot.text !== undefined) {
      const result = results[slot.text];
      if ('error' in result) {
        problems.push({
          path: where(place.origin, unit.source),
          message: result.error,
        });
        ok = false;
      } else {
        bytes = new Uint8Array(Buffer.from(result.text, 'utf8'));
      }
    }
    if (!ok) return;
    const problem = pathProblem(outPath);
    if (problem || outPath === '') {
      problems.push({
        path: where(place.origin, unit.source),
        message: `It renders the path "${outPath}", which ${problem ?? 'is empty'}.`,
      });
      return;
    }
    files.push(output(outPath, bytes));
  });

  const assets = spec.assets ? directoryPrefix(spec.assets) : null;
  if (assets) {
    for (const [path, bytes] of check.contents) {
      if (path.startsWith(assets)) {
        files.push(output(path.slice(assets.length), bytes));
      }
    }
  }
  return { files, problems };

  function output(path: string, bytes: Uint8Array): RenderedFile {
    return {
      path: `${place.base}${path}`,
      bytes,
      conflicts: conflictMode(spec!, path),
      origin: place.origin,
    };
  }
}

/** A placeholder for another step's result: `$ref:steps.<key>.<field>`. */
export const STEP_REF = /^\$ref:steps\.(.+)\.([A-Za-z][A-Za-z0-9_]*)$/;

/** Stands in for step references while a request is checked (they're IDs). */
const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';

function withoutRefs(value: unknown): unknown {
  if (typeof value === 'string') {
    return STEP_REF.test(value) ? PLACEHOLDER_ID : value;
  }
  if (Array.isArray(value)) return value.map(withoutRefs);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, withoutRefs(v)]),
    );
  }
  return value;
}

/**
 * A resource template's request with these parameters: its YAML rendered,
 * read, and checked against the owning service's create request (its own
 * Zod schema from its spec), step references standing in for IDs. The key is
 * the node's key path, or the rendered `resource.key` for a template on its
 * own.
 */
export async function renderResource(
  renderer: Renderer,
  check: PackageCheck,
  parameters: Record<string, unknown>,
  place: RenderPlace,
): Promise<{ resource: RenderedResource | null; problems: PackageProblem[] }> {
  const problems: PackageProblem[] = [];
  const manifest = check.manifest;
  const spec = manifest?.kind === 'Template' ? manifest.spec.resource : null;
  if (!spec) return { resource: null, problems };
  const template = textOf(check.contents.get(spec.request) ?? new Uint8Array());
  if (template === null) {
    problems.push({
      path: where(place.origin, spec.request),
      message: "The file isn't UTF-8 text, so it can't be rendered.",
    });
    return { resource: null, problems };
  }
  const [request, key] = await renderer.render({
    partials: {},
    refBase: place.refBase,
    root: parameters,
    items: [
      { name: spec.request, template, context: parameters },
      { name: 'resource.key', template: spec.key, context: parameters },
    ],
  });
  for (const [result, at] of [
    [request, spec.request],
    [key, 'archeion.yaml#spec.resource.key'],
  ] as const) {
    if ('error' in result) {
      problems.push({ path: where(place.origin, at), message: result.error });
    }
  }
  if ('error' in request || 'error' in key) return { resource: null, problems };

  const document = parseDocument(request.text, { uniqueKeys: true });
  if (document.errors.length > 0) {
    for (const error of document.errors) {
      problems.push({
        path: where(place.origin, spec.request),
        message: `It doesn't render valid YAML: ${error.message.split('\n')[0]}`,
      });
    }
    return { resource: null, problems };
  }
  const body: unknown = document.toJS({ maxAliasCount: 100 });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    problems.push({
      path: where(place.origin, spec.request),
      message: 'It must render an object (the request body).',
    });
    return { resource: null, problems };
  }
  const owners = OWNER_REQUESTS as Record<
    string,
    Record<
      string,
      {
        safeParse: (v: unknown) => {
          success: boolean;
          error?: { issues: { path: PropertyKey[]; message: string }[] };
        };
      }
    >
  >;
  const schema = owners[spec.service]?.[spec.type];
  if (!schema) {
    problems.push({
      path: where(place.origin, 'archeion.yaml#spec.resource'),
      message: `Archeion doesn't make ${spec.service} ${spec.type}s.`,
    });
    return { resource: null, problems };
  }
  const parsed = schema.safeParse(withoutRefs(body));
  if (!parsed.success) {
    for (const issue of parsed.error?.issues ?? []) {
      problems.push({
        path: where(
          place.origin,
          `${spec.request}#/${issue.path.map(String).join('/')}`,
        ),
        message: `${spec.service}'s ${spec.type} request: ${issue.message}`,
      });
    }
    return { resource: null, problems };
  }
  const resourceKey = place.origin !== '' ? place.origin : key.text.trim();
  if (resourceKey === '') {
    problems.push({
      path: where(place.origin, 'archeion.yaml#spec.resource.key'),
      message: 'The key renders empty.',
    });
    return { resource: null, problems };
  }
  return {
    resource: {
      key: resourceKey,
      origin: place.origin,
      service: spec.service,
      type: spec.type,
      request: body as Record<string, unknown>,
    },
    problems,
  };
}
