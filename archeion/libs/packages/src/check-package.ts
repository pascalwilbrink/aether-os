import { Ajv2020 } from 'ajv/dist/2020.js';
import semver from 'semver';
import { parseDocument } from 'yaml';
import type { z } from 'zod';

import {
  zStarterKitManifest,
  zTemplateManifest,
  type ApiTypes,
} from '@archeion/core';

import {
  decodeFiles,
  directoryPrefix,
  isHidden,
  textOf,
  type PackageFileInput,
} from './package-files.js';
import {
  API_VERSION,
  FORMAT_VERSION,
  LIMITS,
  MANIFEST_PATH,
  RESOURCE_TYPES,
  type PackageProblem,
} from './package-format.js';
import { sha256, zipPackage } from './package-zip.js';
import {
  hasType,
  itemsTarget,
  pointerSegments,
  schemaTarget,
} from './pointers.js';

export type TemplateManifest = ApiTypes.TemplateManifest;
export type StarterKitManifest = ApiTypes.StarterKitManifest;
export type Manifest = TemplateManifest | StarterKitManifest;
export type PackageFileRole = ApiTypes.PackageFileRole;
export type PackageKind = Manifest['kind'];
export type FilesSpec = ApiTypes.FilesSpec;
export type FileEntry = ApiTypes.FileEntry;

export interface PackageFileSummary {
  path: string;
  role: PackageFileRole;
  sizeBytes: number;
  sha256: string;
}

/** What checking a package found. */
export interface PackageCheck {
  problems: PackageProblem[];
  /** What the manifest says, when that could be read. */
  kind: PackageKind | null;
  name: string | null;
  version: string | null;
  /** The rest only when there are no problems. */
  manifest: Manifest | null;
  parametersSchema: Record<string, unknown> | null;
  files: PackageFileSummary[];
  contents: ReadonlyMap<string, Uint8Array>;
}

/** A dependency's `ref`, read. */
export interface DependencyRef {
  kind: 'template' | 'starter-kit';
  name: string;
  range: string;
}

const REF = /^(template|starter-kit):([a-z][a-z0-9-]{1,62})@(.+)$/;
const DOCUMENT = /^(README|LICENSE|CHANGELOG)(\.[A-Za-z0-9]+)?$/i;

/** `template:<name>@<range>`, or null when it isn't one. */
export function parseRef(ref: string): DependencyRef | null {
  const match = REF.exec(ref.trim());
  if (!match) return null;
  const range = semver.validRange(match[3]);
  if (range === null) return null;
  return {
    kind: match[1] as DependencyRef['kind'],
    name: match[2],
    range: match[3],
  };
}

/**
 * Checks a package as creating a version would (`../../docs/archeion.md`,
 * Templates and Starter kits), without resolving dependencies: its files,
 * the manifest, the parameter schema and what each file is for. Every
 * problem is reported, not only the first.
 */
export function checkPackage(input: readonly PackageFileInput[]): PackageCheck {
  const problems: PackageProblem[] = [];
  const files = decodeFiles(input, problems);
  const empty = (manifest: Partial<Manifest> | null): PackageCheck => ({
    problems,
    kind: manifest?.kind ?? null,
    name: manifest?.metadata?.name ?? null,
    version: manifest?.metadata?.version ?? null,
    manifest: null,
    parametersSchema: null,
    files: [],
    contents: files,
  });

  const manifest = readManifest(files, problems);
  if (!manifest) return empty(null);

  const schemaPath = manifest.spec.parameters.schema;
  const parametersSchema = readSchema(files, schemaPath, problems);
  const roles = assignRoles(manifest, files, problems);
  checkRequires(manifest, problems);
  if (manifest.kind === 'Template') {
    checkTemplate(manifest, files, problems);
  } else {
    checkStarterKit(manifest, parametersSchema, problems);
  }
  if (manifest.spec.files) {
    checkFiles(
      manifest.spec.files,
      files,
      roles,
      schemaPath,
      parametersSchema,
      problems,
    );
  }

  if (problems.length > 0) return empty(manifest);
  return {
    problems,
    kind: manifest.kind,
    name: manifest.metadata.name,
    version: manifest.metadata.version,
    manifest,
    parametersSchema,
    files: [...files.keys()].sort().map((path) => {
      const bytes = files.get(path) as Uint8Array;
      return {
        path,
        role: roles.get(path) as PackageFileRole,
        sizeBytes: bytes.byteLength,
        sha256: sha256(bytes),
      };
    }),
    contents: files,
  };
}

/** The package as one zip, with its checksum: only for a package without problems. */
export function packageArchive(check: PackageCheck): {
  zip: Uint8Array;
  sha256: string;
  sizeBytes: number;
} {
  const zip = zipPackage(check.contents);
  return { zip, sha256: sha256(zip), sizeBytes: zip.byteLength };
}

function readManifest(
  files: ReadonlyMap<string, Uint8Array>,
  problems: PackageProblem[],
): Manifest | null {
  const bytes = files.get(MANIFEST_PATH);
  if (!bytes) {
    problems.push({
      path: MANIFEST_PATH,
      message: `Every package has an ${MANIFEST_PATH} at its root.`,
    });
    return null;
  }
  if (bytes.byteLength > LIMITS.manifestBytes) {
    problems.push({
      path: MANIFEST_PATH,
      message: `The manifest is ${bytes.byteLength} bytes; at most ${LIMITS.manifestBytes}.`,
    });
    return null;
  }
  const text = textOf(bytes);
  if (text === null) {
    problems.push({
      path: MANIFEST_PATH,
      message: "The manifest isn't UTF-8.",
    });
    return null;
  }
  const document = parseDocument(text, { uniqueKeys: true });
  if (document.errors.length > 0) {
    for (const error of document.errors) {
      problems.push({ path: MANIFEST_PATH, message: error.message });
    }
    return null;
  }
  const value: unknown = document.toJS({ maxAliasCount: 20 });
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    problems.push({
      path: MANIFEST_PATH,
      message: 'The manifest is a mapping (apiVersion, kind, metadata, spec).',
    });
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (raw.apiVersion !== API_VERSION) {
    problems.push({
      path: `${MANIFEST_PATH}#apiVersion`,
      message: `Must be ${API_VERSION}.`,
    });
  }
  const schema: z.ZodType<Manifest> | null =
    raw.kind === 'Template'
      ? zTemplateManifest
      : raw.kind === 'StarterKit'
        ? zStarterKitManifest
        : null;
  if (!schema) {
    problems.push({
      path: `${MANIFEST_PATH}#kind`,
      message: 'Must be Template or StarterKit.',
    });
    return null;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      problems.push({
        path: `${MANIFEST_PATH}#${issue.path.join('.')}`,
        message: issue.message,
      });
    }
    return null;
  }
  const unknown = unknownKeys(raw, parsed.data, '');
  for (const key of unknown) {
    problems.push({
      path: `${MANIFEST_PATH}#${key}`,
      message: 'Not a field of the manifest.',
    });
  }
  return unknown.length > 0 || problems.length > 0 ? null : parsed.data;
}

/**
 * Keys in what was written that the manifest's schema dropped (a typo, a
 * field of another kind), by dot path. `with` is a dependency's own
 * parameters, which are free.
 */
function unknownKeys(raw: unknown, parsed: unknown, at: string): string[] {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    return raw.flatMap((item, index) =>
      unknownKeys(item, parsed[index], `${at}${at ? '.' : ''}${index}`),
    );
  }
  if (!isObject(raw) || !isObject(parsed)) return [];
  return Object.keys(raw).flatMap((key) => {
    const path = `${at}${at ? '.' : ''}${key}`;
    if (!(key in parsed)) return [path];
    if (key === 'with') return [];
    return unknownKeys(raw[key], parsed[key], path);
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSchema(
  files: ReadonlyMap<string, Uint8Array>,
  path: string,
  problems: PackageProblem[],
): Record<string, unknown> | null {
  const at = `${MANIFEST_PATH}#spec.parameters.schema`;
  const bytes = files.get(path);
  if (!bytes) {
    problems.push({ path: at, message: `${path} isn't in the package.` });
    return null;
  }
  if (bytes.byteLength > LIMITS.schemaBytes) {
    problems.push({
      path,
      message: `The parameter schema is ${bytes.byteLength} bytes; at most ${LIMITS.schemaBytes}.`,
    });
    return null;
  }
  let schema: unknown;
  try {
    schema = JSON.parse(textOf(bytes) ?? '');
  } catch {
    problems.push({ path, message: "The parameter schema isn't JSON." });
    return null;
  }
  if (!isObject(schema) || schema.type !== 'object') {
    problems.push({
      path,
      message: 'The parameter schema describes an object (`"type": "object"`).',
    });
    return null;
  }
  const writeOnly = writeOnlyPaths(schema, '');
  for (const where of writeOnly) {
    problems.push({
      path,
      message: `${where || 'The schema'} is writeOnly: parameters are kept in plans and versions, so they can't be secrets.`,
    });
  }
  try {
    new Ajv2020({ strict: true, allErrors: true }).compile(schema);
  } catch (error) {
    problems.push({
      path,
      message: `Not a JSON Schema (2020-12): ${(error as Error).message}`,
    });
    return null;
  }
  return writeOnly.length > 0 ? null : schema;
}

function writeOnlyPaths(value: unknown, at: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      writeOnlyPaths(item, `${at}/${index}`),
    );
  }
  if (!isObject(value)) return [];
  const own = value.writeOnly === true ? [at || '/'] : [];
  return [
    ...own,
    ...Object.entries(value).flatMap(([key, child]) =>
      writeOnlyPaths(child, `${at}/${key}`),
    ),
  ];
}

/** What each file is for; a file that's for nothing is a problem. */
function assignRoles(
  manifest: Manifest,
  files: ReadonlyMap<string, Uint8Array>,
  problems: PackageProblem[],
): Map<string, PackageFileRole> {
  const roles = new Map<string, PackageFileRole>();
  const directories: [string, PackageFileRole, string][] = [];
  const singles = new Map<string, PackageFileRole>([
    [MANIFEST_PATH, 'manifest'],
    [manifest.spec.parameters.schema, 'schema'],
  ]);
  const spec = manifest.spec.files;
  {
    if (spec) {
      const named: [string | undefined, PackageFileRole, string][] = [
        [spec.source, 'template', 'source'],
        [spec.partials, 'partial', 'partials'],
        [spec.assets, 'asset', 'assets'],
      ];
      for (const [directory, role, field] of named) {
        if (directory === undefined) continue;
        const prefix = directoryPrefix(directory);
        if (!prefix) {
          problems.push({
            path: `${MANIFEST_PATH}#spec.files.${field}`,
            message: 'Must be a directory of the package (`templates/`).',
          });
          continue;
        }
        directories.push([prefix, role, field]);
      }
      for (const [a, , fieldA] of directories) {
        for (const [b, , fieldB] of directories) {
          if (fieldA !== fieldB && b.startsWith(a)) {
            problems.push({
              path: `${MANIFEST_PATH}#spec.files.${fieldB}`,
              message: `Is inside ${fieldA} (${a}); the directories are apart.`,
            });
          }
        }
      }
    }
    if (manifest.kind === 'Template' && manifest.spec.resource) {
      singles.set(manifest.spec.resource.request, 'template');
    }
  }

  for (const path of files.keys()) {
    const role =
      singles.get(path) ??
      directories.find(([prefix]) => path.startsWith(prefix))?.[1] ??
      (!path.includes('/') && DOCUMENT.test(path) ? 'document' : undefined);
    if (!role) {
      problems.push({
        path,
        message:
          manifest.kind === 'StarterKit' && !spec
            ? 'A starter kit without files of its own (spec.files) holds only its manifest, its parameter schema and documents (README, LICENSE, CHANGELOG).'
            : "The file isn't part of the package: it's in none of the manifest's directories.",
      });
      continue;
    }
    if (isHidden(path) && role !== 'template' && role !== 'asset') {
      problems.push({
        path,
        message:
          'Hidden files are only allowed among the templates and assets.',
      });
    }
    if (role === 'partial' && !path.endsWith('.hbs')) {
      problems.push({ path, message: 'Partials are Handlebars files (.hbs).' });
    }
    roles.set(path, role);
  }
  for (const [prefix, , field] of directories) {
    if (![...files.keys()].some((path) => path.startsWith(prefix))) {
      problems.push({
        path: `${MANIFEST_PATH}#spec.files.${field}`,
        message: `No file is in ${prefix}.`,
      });
    }
  }
  return roles;
}

function checkRequires(manifest: Manifest, problems: PackageProblem[]): void {
  const range = manifest.spec.requires?.archeion;
  if (range === undefined) return;
  const at = `${MANIFEST_PATH}#spec.requires.archeion`;
  if (semver.validRange(range) === null) {
    problems.push({ path: at, message: `${range} isn't a version range.` });
  } else if (!semver.satisfies(FORMAT_VERSION, range)) {
    problems.push({
      path: at,
      message: `Written for package format ${range}; this Archeion reads ${FORMAT_VERSION}.`,
    });
  }
}

function checkTemplate(
  manifest: TemplateManifest,
  files: ReadonlyMap<string, Uint8Array>,
  problems: PackageProblem[],
): void {
  const { files: spec, resource } = manifest.spec;
  if (Boolean(spec) === Boolean(resource)) {
    problems.push({
      path: `${MANIFEST_PATH}#spec`,
      message:
        'A template renders files (spec.files) or a resource (spec.resource): exactly one.',
    });
    return;
  }
  if (manifest.spec.setup) {
    if (resource) {
      problems.push({
        path: `${MANIFEST_PATH}#spec.setup`,
        message:
          'Only a file template or a starter kit has a setup task: a resource is made by its step.',
      });
    } else if (manifest.spec.setup.agent !== undefined) {
      problems.push({
        path: `${MANIFEST_PATH}#spec.setup.agent`,
        message:
          'A template has no dependencies to name an agent from: leave it out, and whoever makes the plan names one.',
      });
    }
  }
  if (resource) {
    const types = RESOURCE_TYPES[resource.service] ?? [];
    if (!types.includes(resource.type)) {
      problems.push({
        path: `${MANIFEST_PATH}#spec.resource`,
        message: `${resource.service} / ${resource.type} isn't a resource Archeion provisions yet (${Object.entries(
          RESOURCE_TYPES,
        )
          .flatMap(([service, kinds]) =>
            kinds.map((kind) => `${service} / ${kind}`),
          )
          .join(', ')}).`,
      });
    }
    if (!files.has(resource.request)) {
      problems.push({
        path: `${MANIFEST_PATH}#spec.resource.request`,
        message: `${resource.request} isn't in the package.`,
      });
    }
  }
}

function checkStarterKit(
  manifest: StarterKitManifest,
  parametersSchema: Record<string, unknown> | null,
  problems: PackageProblem[],
): void {
  const parameters = isObject(parametersSchema?.properties)
    ? Object.keys(parametersSchema.properties)
    : null;
  const dependencies = manifest.spec.dependencies ?? [];
  if (dependencies.length === 0 && !manifest.spec.files) {
    problems.push({
      path: `${MANIFEST_PATH}#spec`,
      message:
        'A starter kit has dependencies, files of its own (spec.files), or both.',
    });
  }
  const keys = new Set<string>();
  for (const dependency of dependencies) {
    const at = `dependencies.${dependency.key}`;
    if (keys.has(dependency.key)) {
      problems.push({ path: at, message: 'Two dependencies have this key.' });
    }
    keys.add(dependency.key);
    const ref = parseRef(dependency.ref);
    if (!ref) {
      problems.push({
        path: at,
        message: `${dependency.ref} isn't a reference (template:<name>@<range> or starter-kit:<name>@<range>).`,
      });
    } else if (
      ref.kind === 'starter-kit' &&
      ref.name === manifest.metadata.name
    ) {
      problems.push({
        path: at,
        message: 'A starter kit can’t depend on itself.',
      });
    }
    const given = new Set(Object.keys(dependency.with ?? {}));
    for (const name of dependency.inherit ?? []) {
      if (given.has(name)) {
        problems.push({
          path: at,
          message: `${name} is both inherited and given in with: choose one.`,
        });
      }
      if (parameters && !parameters.includes(name)) {
        problems.push({
          path: at,
          message: `${name} is inherited, but the kit has no such parameter.`,
        });
      }
    }
    if (dependency.when !== undefined && parametersSchema) {
      const problem = pointerProblem(
        parametersSchema,
        dependency.when,
        'boolean',
      );
      if (problem) {
        problems.push({ path: at, message: `when: ${problem}` });
      }
    }
  }
  const agent = manifest.spec.setup?.agent;
  if (agent !== undefined && !keys.has(agent.split('.')[0])) {
    problems.push({
      path: `${MANIFEST_PATH}#spec.setup.agent`,
      message: `${agent.split('.')[0]} isn't one of the kit's dependencies.`,
    });
  }
}

/**
 * Why a pointer doesn't name a value of the type in the schema, or null.
 */
function pointerProblem(
  schema: Record<string, unknown>,
  pointer: string,
  type: 'array' | 'boolean' | null,
): string | null {
  if (!pointerSegments(pointer)) return `${pointer} isn't a JSON pointer.`;
  const target = schemaTarget(schema, pointer);
  if (!target) return `${pointer} isn't in the parameter schema.`;
  if (type && !hasType(target.schema, type)) {
    return `${pointer} must be ${type === 'array' ? 'a list' : 'a boolean'} in the parameter schema (\`"type": "${type}"\`).`;
  }
  return null;
}

/** A file template's or a kit's own files: what each entry points at, and the size of what's rendered. */
function checkFiles(
  spec: FilesSpec,
  files: ReadonlyMap<string, Uint8Array>,
  roles: ReadonlyMap<string, PackageFileRole>,
  schemaPath: string,
  parametersSchema: Record<string, unknown> | null,
  problems: PackageProblem[],
): void {
  for (const [path, bytes] of files) {
    if (
      roles.get(path) === 'template' &&
      path.endsWith('.hbs') &&
      bytes.byteLength > LIMITS.renderedFileBytes
    ) {
      problems.push({
        path,
        message: `A file rendered is at most ${LIMITS.renderedFileBytes} bytes (1 MiB); this one is ${bytes.byteLength}.`,
      });
    }
  }
  const prefix = directoryPrefix(spec.source);
  const seen = new Set<string>();
  (spec.entries ?? []).forEach((entry, index) => {
    const at = `${MANIFEST_PATH}#spec.files.entries.${index}`;
    if (seen.has(entry.source)) {
      problems.push({ path: at, message: `${entry.source} has two entries.` });
    }
    seen.add(entry.source);
    if (prefix && !files.has(`${prefix}${entry.source}`)) {
      problems.push({
        path: at,
        message: `${prefix}${entry.source} isn't in the package.`,
      });
    }
    if (entry.each !== undefined && entry.context !== undefined) {
      problems.push({
        path: at,
        message: 'each or context, not both.',
      });
    }
    if (!parametersSchema) return;
    const checks: [string | undefined, 'array' | 'boolean' | null, string][] = [
      [entry.each, 'array', 'each'],
      [entry.context, null, 'context'],
      [entry.when, 'boolean', 'when'],
    ];
    for (const [pointer, type, field] of checks) {
      if (pointer === undefined) continue;
      const problem = pointerProblem(parametersSchema, pointer, type);
      if (problem) problems.push({ path: at, message: `${field}: ${problem}` });
    }
    if (entry.schema) {
      const pointer = entry.each ?? entry.context;
      const target = entry.each
        ? itemsTarget(parametersSchema, entry.each)
        : pointer
          ? schemaTarget(parametersSchema, pointer)
          : { schema: parametersSchema, location: '#' };
      const [file, fragment = ''] = entry.schema.$ref.split('#');
      const expected = target ? target.location : null;
      if (file !== schemaPath) {
        problems.push({
          path: at,
          message: `schema: only a $ref into the package's own schema (${schemaPath}#…).`,
        });
      } else if (expected !== null && `#${fragment}` !== expected) {
        problems.push({
          path: at,
          message: `schema: the file sees ${schemaPath}${expected}, not ${entry.schema.$ref}.`,
        });
      }
    }
  });
}
