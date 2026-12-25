import semver from 'semver';

import type { ApiTypes } from '@archeion/core';
import {
  parseRef,
  sha256,
  valueAt,
  type PackageCheck,
  type PackageProblem,
} from '@archeion/packages';
import {
  renderFiles,
  renderResource,
  STEP_REF,
  where,
  type RenderedFile,
  type RenderedResource,
  type Renderer,
  type RenderItem,
} from '@archeion/rendering';

import {
  canonicalJson,
  checkParameters,
  lookup,
  singleExpression,
} from './parameters.js';

export type ItemKind = 'template' | 'starter-kit';

/** A version the catalog offers. */
export interface CatalogVersion {
  versionId: string;
  kind: ItemKind;
  name: string;
  version: string;
  status: ApiTypes.VersionStatus;
  /** The package's checksum. */
  sha256: string;
}

/** What composing reads from the organization's catalog. */
export interface CompositionCatalog {
  /** The published and deprecated versions of the active template or kit with this name; none when there's no such item. */
  versions(kind: ItemKind, name: string): Promise<CatalogVersion[]>;
  /** A version's package, read and checked. */
  load(version: CatalogVersion): Promise<PackageCheck>;
}

export type CompositionErrorCode =
  | 'DEPENDENCY_CYCLE'
  | 'DEPENDENCY_UNRESOLVED'
  | 'VERSION_CONFLICT'
  | 'PARAMETERS_INVALID'
  | 'RENDER_FAILED'
  | 'RENDER_TOO_LARGE'
  | 'RESOURCE_CONFLICT';

/** Composing was refused: one code, every problem found under it. */
export class CompositionError extends Error {
  constructor(
    readonly code: CompositionErrorCode,
    readonly problems: PackageProblem[],
    message: string,
  ) {
    super(message);
  }
}

export const COMPOSITION_LIMITS = {
  /** Levels of nesting under the root. */
  depth: 8,
  /** Templates and kits in one composition. */
  nodes: 200,
  /** Bytes of files one composition makes. */
  outputBytes: 20 * 1024 * 1024,
} as const;

export interface CompositionNode {
  key: string;
  parentKey: string | null;
  kind: ItemKind;
  name: string;
  version: string;
  versionId: string;
  status: ApiTypes.VersionStatus;
  sha256: string;
  parameters: Record<string, unknown>;
}

export interface ComposedResource extends RenderedResource {
  dependsOn: string[];
}

export interface ComposedFile extends RenderedFile {
  sha256: string;
}

export interface Composition {
  nodes: CompositionNode[];
  resources: ComposedResource[];
  files: ComposedFile[];
  inputsSha256: string;
  outputSha256: string;
}

/** A node while composing: where it is, what it is, and with what. */
interface Visit {
  key: string;
  parentKey: string | null;
  version: CatalogVersion;
  check: PackageCheck;
  parameters: Record<string, unknown>;
  /** Its parameters passed their schema: only then are it and its dependencies followed and rendered. */
  valid: boolean;
  base: string;
  trail: string[];
}

type Found = { code: CompositionErrorCode; problem: PackageProblem };

const ORDER: CompositionErrorCode[] = [
  'DEPENDENCY_CYCLE',
  'DEPENDENCY_UNRESOLVED',
  'VERSION_CONFLICT',
  'PARAMETERS_INVALID',
  'RENDER_FAILED',
  'RESOURCE_CONFLICT',
  'RENDER_TOO_LARGE',
];

const MESSAGES: Record<CompositionErrorCode, string> = {
  DEPENDENCY_CYCLE: 'The composition reaches a starter kit from itself.',
  DEPENDENCY_UNRESOLVED:
    'Some dependencies have no published version that fits.',
  VERSION_CONFLICT:
    'Dependencies ask for versions of the same template or kit that no one version satisfies.',
  PARAMETERS_INVALID: "Some parameters don't match their schema.",
  RENDER_FAILED: 'Some templates failed to render.',
  RESOURCE_CONFLICT: 'Two parts of the composition make the same thing.',
  RENDER_TOO_LARGE: 'The composition makes too much.',
};

function refuse(found: Found[]): never {
  const code = ORDER.find((c) =>
    found.some((f) => f.code === c),
  ) as CompositionErrorCode;
  throw new CompositionError(
    code,
    found.filter((f) => f.code === code).map((f) => f.problem),
    MESSAGES[code],
  );
}

const itemKey = (kind: ItemKind, name: string) => `${kind}:${name}`;
const kindOf = (check: PackageCheck): ItemKind =>
  check.manifest?.kind === 'StarterKit' ? 'starter-kit' : 'template';
const childKey = (parent: string, key: string) =>
  parent === '' ? key : `${parent}.${key}`;
const prefix = (key: string) => (key === '' ? '' : `${key}.`);

/** A version fits a range: a published one in it, a deprecated one only when named exactly. */
function fits(version: CatalogVersion, range: string): boolean {
  if (version.status === 'deprecated') {
    const exact = semver.valid(range);
    return exact !== null && semver.eq(exact, version.version);
  }
  return (
    version.status === 'published' && semver.satisfies(version.version, range)
  );
}

/**
 * Composes a template or starter kit version with parameters
 * (`../../docs/archeion.md`, Composition): every dependency resolved to the
 * highest version that fits every range asking for it (one version per
 * template or kit), parameters merged down (the dependency's defaults, then
 * `inherit`, then `with`) and checked against each package's schema,
 * dependencies left out unless their `when` is true, then every node
 * rendered: its files under its path, its resource with references to other
 * steps, ordered so a step comes after those it references. Refused with
 * every problem found (`CompositionError`).
 */
export async function compose(
  catalog: CompositionCatalog,
  renderer: Renderer,
  root: CatalogVersion,
  input: Record<string, unknown>,
): Promise<Composition> {
  const loaded = new Map<string, Promise<PackageCheck>>();
  const load = (version: CatalogVersion) => {
    let check = loaded.get(version.versionId);
    if (!check) {
      check = catalog.load(version);
      loaded.set(version.versionId, check);
    }
    return check;
  };
  const offered = new Map<string, Promise<CatalogVersion[]>>();
  const versionsOf = (kind: ItemKind, name: string) => {
    const key = itemKey(kind, name);
    let versions = offered.get(key);
    if (!versions) {
      versions = catalog.versions(kind, name);
      offered.set(key, versions);
    }
    return versions;
  };

  const rootCheck = await load(root);
  let choices = new Map<string, CatalogVersion>();
  for (let round = 0; ; round++) {
    if (round > COMPOSITION_LIMITS.depth + 2) {
      refuse([
        {
          code: 'VERSION_CONFLICT',
          problem: {
            path: '',
            message: "The dependencies' versions don't settle.",
          },
        },
      ]);
    }
    const walk = await traverse(choices);
    const next = new Map<string, CatalogVersion>();
    const unresolved: Found[] = [];
    for (const [item, asks] of walk.asks) {
      const [kind, name] = item.split(/:(.*)/s) as [ItemKind, string];
      const versions = await versionsOf(kind, name);
      const candidates = versions
        .filter((v) => asks.every((ask) => fits(v, ask.range)))
        .sort((a, b) => semver.rcompare(a.version, b.version));
      if (candidates[0]) {
        next.set(item, candidates[0]);
        continue;
      }
      const alone = asks.filter(
        (ask) => !versions.some((v) => fits(v, ask.range)),
      );
      if (alone.length > 0 || asks.length === 1) {
        for (const ask of alone.length > 0 ? alone : asks) {
          unresolved.push({
            code: 'DEPENDENCY_UNRESOLVED',
            problem: {
              path: ask.path,
              message:
                versions.length === 0
                  ? `There's no published ${kind} ${name}.`
                  : `No published version of ${kind} ${name} satisfies ${ask.range}.`,
            },
          });
        }
      } else {
        unresolved.push({
          code: 'VERSION_CONFLICT',
          problem: {
            path: asks.map((ask) => ask.path).join(', '),
            message: `No one version of ${kind} ${name} satisfies ${asks
              .map((ask) => `${ask.range} (${ask.path})`)
              .join(' and ')}.`,
          },
        });
      }
    }
    if (unresolved.length > 0) refuse([...walk.found, ...unresolved]);
    const settled =
      next.size === choices.size &&
      [...next].every(
        ([item, v]) => choices.get(item)?.versionId === v.versionId,
      );
    if (!settled) {
      choices = next;
      continue;
    }
    if (walk.found.length > 0) refuse(walk.found);
    return render(walk.visits);
  }

  /** One pass over the tree with the versions chosen so far: the nodes reached, the ranges asked for, the problems. */
  async function traverse(chosen: ReadonlyMap<string, CatalogVersion>) {
    const visits: Visit[] = [];
    const asks = new Map<string, { range: string; path: string }[]>();
    const found: Found[] = [];
    const rootParameters = checkParameters(
      '',
      root.sha256,
      rootCheck.parametersSchema ?? {},
      input,
    );
    for (const problem of rootParameters.problems) {
      found.push({ code: 'PARAMETERS_INVALID', problem });
    }
    await visit({
      key: '',
      parentKey: null,
      version: root,
      check: rootCheck,
      parameters: rootParameters.parameters,
      valid: rootParameters.problems.length === 0,
      base: '',
      trail: [itemKey(root.kind, root.name)],
    });
    return { visits, asks, found };

    async function visit(node: Visit): Promise<void> {
      visits.push(node);
      if (visits.length > COMPOSITION_LIMITS.nodes) {
        if (visits.length === COMPOSITION_LIMITS.nodes + 1) {
          found.push({
            code: 'DEPENDENCY_UNRESOLVED',
            problem: {
              path: node.key,
              message: `A composition holds at most ${COMPOSITION_LIMITS.nodes} templates and kits.`,
            },
          });
        }
        return;
      }
      const manifest = node.check.manifest;
      if (!node.valid || manifest?.kind !== 'StarterKit') return;
      for (const dependency of manifest.spec.dependencies ?? []) {
        const key = childKey(node.key, dependency.key);
        if (
          dependency.when !== undefined &&
          valueAt(node.parameters, dependency.when) !== true
        ) {
          continue;
        }
        const ref = parseRef(dependency.ref);
        if (!ref) continue;
        const item = itemKey(ref.kind, ref.name);
        if (node.trail.includes(item)) {
          found.push({
            code: 'DEPENDENCY_CYCLE',
            problem: {
              path: key,
              message: `${[...node.trail, item].join(' → ')}.`,
            },
          });
          continue;
        }
        if (node.trail.length > COMPOSITION_LIMITS.depth) {
          found.push({
            code: 'DEPENDENCY_UNRESOLVED',
            problem: {
              path: key,
              message: `Dependencies nest at most ${COMPOSITION_LIMITS.depth} levels deep.`,
            },
          });
          continue;
        }
        const list = asks.get(item) ?? [];
        list.push({ range: ref.range, path: key });
        asks.set(item, list);
        const version = chosen.get(item);
        if (!version || !fits(version, ref.range)) continue;
        const check = await load(version);
        const merged = await mergeParameters(node, dependency);
        for (const problem of merged.problems) found.push(problem);
        let parameters: Record<string, unknown> = {};
        let valid = false;
        if (merged.problems.length === 0) {
          const checked = checkParameters(
            key,
            version.sha256,
            check.parametersSchema ?? {},
            merged.parameters,
          );
          for (const problem of checked.problems) {
            found.push({ code: 'PARAMETERS_INVALID', problem });
          }
          parameters = checked.parameters;
          valid = checked.problems.length === 0;
        }
        await visit({
          key,
          parentKey: node.key,
          version,
          check,
          parameters,
          valid,
          base: `${node.base}${dependency.path ? `${dependency.path.replace(/\/+$/, '')}/` : ''}`,
          trail: [...node.trail, item],
        });
      }
    }
  }

  /** A dependency's parameters before its own schema: `inherit`, then `with` rendered over the kit's parameters. */
  async function mergeParameters(
    kit: Visit,
    dependency: ApiTypes.KitDependency,
  ): Promise<{ parameters: Record<string, unknown>; problems: Found[] }> {
    const parameters: Record<string, unknown> = {};
    const problems: Found[] = [];
    for (const name of dependency.inherit ?? []) {
      if (Object.hasOwn(kit.parameters, name)) {
        parameters[name] = structuredClone(kit.parameters[name]);
      }
    }
    const at = (path: string) =>
      where(
        kit.key,
        `archeion.yaml#spec.dependencies.${dependency.key}.with${path}`,
      );
    const items: RenderItem[] = [];
    const assign: ((text: string) => void)[] = [];
    const build = (value: unknown, path: string, set: (v: unknown) => void) => {
      if (typeof value === 'string') {
        const single = singleExpression(value);
        if (single) {
          const found = lookup(kit.parameters, single);
          if (found === undefined) {
            problems.push({
              code: 'RENDER_FAILED',
              problem: {
                path: at(path),
                message: `${single.join('.')} isn't among the kit's parameters.`,
              },
            });
          } else {
            set(structuredClone(found));
          }
        } else if (value.includes('{{')) {
          items.push({
            name: at(path),
            template: value,
            context: kit.parameters,
          });
          assign.push(set);
        } else {
          set(value);
        }
      } else if (Array.isArray(value)) {
        const list: unknown[] = [];
        set(list);
        value.forEach((v, i) => build(v, `${path}.${i}`, (x) => (list[i] = x)));
      } else if (typeof value === 'object' && value !== null) {
        const object: Record<string, unknown> = {};
        set(object);
        for (const [k, v] of Object.entries(value)) {
          build(v, `${path}.${k}`, (x) => (object[k] = x));
        }
      } else {
        set(value);
      }
    };
    for (const [name, value] of Object.entries(dependency.with ?? {})) {
      build(value, `.${name}`, (v) => (parameters[name] = v));
    }
    const results = await renderer.render({
      partials: {},
      refBase: prefix(kit.key),
      root: kit.parameters,
      items,
    });
    results.forEach((result, i) => {
      if ('error' in result) {
        problems.push({
          code: 'RENDER_FAILED',
          problem: { path: items[i].name, message: result.error },
        });
      } else {
        assign[i](result.text);
      }
    });
    return { parameters, problems };
  }

  /** Every valid node rendered, the outputs checked against each other. */
  async function render(visits: Visit[]): Promise<Composition> {
    const found: Found[] = [];
    const resources: RenderedResource[] = [];
    const files: RenderedFile[] = [];
    for (const node of visits) {
      const kit = node.check.manifest?.kind === 'StarterKit';
      const place = {
        origin: node.key,
        base: node.base,
        refBase: kit ? prefix(node.key) : prefix(node.parentKey ?? ''),
      };
      const rendered = await renderFiles(
        renderer,
        node.check,
        node.parameters,
        place,
      );
      files.push(...rendered.files);
      for (const problem of rendered.problems)
        found.push({ code: 'RENDER_FAILED', problem });
      if (!kit) {
        const resource = await renderResource(
          renderer,
          node.check,
          node.parameters,
          place,
        );
        if (resource.resource) resources.push(resource.resource);
        for (const problem of resource.problems)
          found.push({ code: 'RENDER_FAILED', problem });
      }
    }

    const byPath = new Map<string, RenderedFile>();
    let total = 0;
    for (const file of files) {
      total += file.bytes.byteLength;
      const other = byPath.get(file.path);
      if (other) {
        found.push({
          code: 'RESOURCE_CONFLICT',
          problem: {
            path: file.path,
            message: `Written by ${other.origin || 'the root'} and by ${file.origin || 'the root'}.`,
          },
        });
      } else {
        byPath.set(file.path, file);
      }
    }
    if (total > COMPOSITION_LIMITS.outputBytes) {
      found.push({
        code: 'RENDER_TOO_LARGE',
        problem: {
          path: '',
          message: `The files are ${total} bytes; at most ${COMPOSITION_LIMITS.outputBytes} (20 MiB) a composition.`,
        },
      });
    }

    const keys = new Map<string, RenderedResource>();
    for (const resource of resources) {
      if (keys.has(resource.key)) {
        found.push({
          code: 'RESOURCE_CONFLICT',
          problem: {
            path: resource.origin,
            message: `Two steps have the key ${resource.key}.`,
          },
        });
      }
      keys.set(resource.key, resource);
    }
    const known = [...keys.keys()].sort((a, b) => b.length - a.length);
    const composed: ComposedResource[] = resources.map((resource) => {
      const dependsOn = new Set<string>();
      const scan = (value: unknown) => {
        if (typeof value === 'string') {
          if (!STEP_REF.test(value)) return;
          const body = value.slice('$ref:steps.'.length);
          const target = known.find(
            (k) =>
              body.startsWith(`${k}.`) &&
              !body.slice(k.length + 1).includes('.'),
          );
          if (!target || target === resource.key) {
            found.push({
              code: 'RENDER_FAILED',
              problem: {
                path: resource.origin,
                message: `${value} names ${target ? 'its own step' : "a step the composition doesn't make"}.`,
              },
            });
          } else {
            dependsOn.add(target);
          }
        } else if (Array.isArray(value)) {
          value.forEach(scan);
        } else if (typeof value === 'object' && value !== null) {
          Object.values(value).forEach(scan);
        }
      };
      scan(resource.request);
      return { ...resource, dependsOn: [...dependsOn].sort() };
    });
    const ordered = order(composed, found);
    if (found.length > 0) refuse(found);

    const outputs: ComposedFile[] = [...byPath.values()]
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .map((file) => ({ ...file, sha256: sha256(file.bytes) }));
    const nodes: CompositionNode[] = visits.map((node) => ({
      key: node.key,
      parentKey: node.parentKey,
      kind: kindOf(node.check),
      name: node.version.name,
      version: node.version.version,
      versionId: node.version.versionId,
      status: node.version.status,
      sha256: node.version.sha256,
      parameters: node.parameters,
    }));
    const digest = (value: unknown) =>
      sha256(new Uint8Array(Buffer.from(canonicalJson(value), 'utf8')));
    return {
      nodes,
      resources: ordered,
      files: outputs,
      inputsSha256: digest({
        packages: nodes.map((node) => [node.key, node.sha256]),
        parameters: input,
      }),
      outputSha256: digest({
        resources: ordered,
        files: outputs.map((file) => [file.path, file.sha256, file.conflicts]),
      }),
    };
  }
}

/** Steps after the steps they reference, otherwise in the tree's order; a loop is a cycle. */
function order(
  resources: ComposedResource[],
  found: Found[],
): ComposedResource[] {
  const byKey = new Map(resources.map((r) => [r.key, r]));
  const done = new Set<string>();
  const doing: string[] = [];
  const out: ComposedResource[] = [];
  const place = (resource: ComposedResource) => {
    if (done.has(resource.key)) return;
    if (doing.includes(resource.key)) {
      found.push({
        code: 'DEPENDENCY_CYCLE',
        problem: {
          path: resource.origin,
          message: `The steps reference each other: ${[...doing.slice(doing.indexOf(resource.key)), resource.key].join(' → ')}.`,
        },
      });
      return;
    }
    doing.push(resource.key);
    for (const key of resource.dependsOn) {
      const target = byKey.get(key);
      if (target) place(target);
    }
    doing.pop();
    done.add(resource.key);
    out.push(resource);
  };
  resources.forEach(place);
  return out;
}
