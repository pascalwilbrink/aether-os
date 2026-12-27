import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { ProblemException, type ApiTypes } from '@archeion/core';
import {
  compose,
  CompositionError,
  type CatalogVersion,
  type CompositionCatalog,
  type Composition,
  type ItemKind,
} from '@archeion/composition';
import {
  checkPackage,
  parseRef,
  PackageStore,
  sha256,
  textOf,
  unzipPackage,
  zipPackage,
  type PackageCheck,
} from '@archeion/packages';
import { RenderAborted, Renderer } from '@archeion/rendering';

import { CatalogPackages } from './catalog-packages.service.js';
import { kindOfRef, type CatalogKind } from './catalog-kind.js';
import type { CatalogVersionEntity } from './catalog-version.entity.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';
import { highestSatisfying } from './dependencies.js';

/** The files a render returns inline: 5 MiB. */
export const INLINE_RENDER_BYTES = 5 * 1024 * 1024;

/** Packages read from Loculus, kept by checksum (they never change). */
const CACHED_PACKAGES = 50;

/** A version as composing sees it, with where its package is kept. */
type StoredVersion = CatalogVersion & {
  fileId: string;
  /** The organization it belongs to, or the shared catalog. */
  scope: string;
};

/**
 * Whose catalog a root's dependencies resolve in: its own. The
 * organization's (with what it accepted from others, falling back to the
 * shared catalog); a shared root's only the shared catalog, so an
 * organization's items never stand in for a shared kit's own; and a root
 * another organization shared, its owner's (without what was shared with
 * the owner, which isn't passed on).
 */
const scopeOf = (
  root: CatalogVersion,
  organizationId: string,
): { scope: string; viaShares: boolean } => {
  const scope = (root as Partial<StoredVersion>).scope ?? organizationId;
  return { scope, viaShares: scope === organizationId };
};

/** What a provisioning plan is made from. */
export interface PlanComposition {
  root: CatalogVersion & { displayName: string | null };
  composition: Composition;
  /** The root's `spec.setup`, rendered; null without one. */
  setup: { title: string; instructions: string; agent: string | null } | null;
}

/** Composition's refusals as problem details; anything else as it is. */
function asProblem(error: unknown): unknown {
  if (error instanceof CompositionError) {
    return new ProblemException(409, error.code, error.message, {
      problems: error.problems,
    });
  }
  if (error instanceof RenderAborted) {
    return new ProblemException(
      409,
      'RENDER_FAILED',
      'A template ran over what rendering allows.',
      { problems: [{ path: error.item, message: error.message }] },
    );
  }
  return error;
}

const refKind = (kind: CatalogKind): ItemKind =>
  kind === 'template' ? 'template' : 'starter-kit';

/**
 * Composing and rendering (`POST …/compositions`, `POST …/renders`): the
 * root version found, the catalog offered to `compose` (the organization's
 * active items' published and deprecated versions, packages read from
 * Loculus), and the result shaped for the API. Nothing is kept.
 */
@Injectable()
export class CompositionsService {
  private readonly packages = new Map<string, PackageCheck>();

  constructor(
    private readonly versions: CatalogVersionsService,
    private readonly catalog: CatalogService,
    private readonly store: PackageStore,
    private readonly catalogPackages: CatalogPackages,
  ) {}

  /**
   * `output`: `composition` (no contents), `inline` (the contents in the
   * answer) or `zip` (kept as a file of `request.projectId` with the
   * caller's token).
   */
  async compose(
    organizationId: string,
    request: ApiTypes.RenderRequest,
    output: 'composition' | 'inline' | 'zip',
    callerToken?: string,
  ): Promise<ApiTypes.CompositionResponse> {
    if ((output === 'zip') !== (request.projectId !== undefined)) {
      throw new BadRequestException(
        output === 'zip'
          ? 'projectId: a zip is kept in a project.'
          : 'projectId: only with as=zip.',
      );
    }
    const withContents = output === 'inline';
    const root = await this.root(organizationId, request.source);
    const renderer = new Renderer();
    let composition: Composition;
    try {
      composition = await compose(
        this.offer(scopeOf(root, organizationId)),
        renderer,
        root,
        request.parameters ?? {},
      );
    } catch (error) {
      throw asProblem(error);
    } finally {
      await renderer.close();
    }
    if (withContents) {
      const total = composition.files.reduce(
        (sum, file) => sum + file.bytes.byteLength,
        0,
      );
      if (total > INLINE_RENDER_BYTES) {
        throw new ProblemException(
          409,
          'RENDER_TOO_LARGE',
          `The files are ${total} bytes; a render returns at most ${INLINE_RENDER_BYTES} (5 MiB).`,
          { problems: [] },
        );
      }
    }
    const archive =
      output === 'zip'
        ? await this.keep(
            organizationId,
            request.projectId as string,
            root,
            composition,
            callerToken as string,
          )
        : undefined;
    return {
      ...(archive ? { archive } : {}),
      nodes: composition.nodes,
      resources: composition.resources.map((resource) => ({
        key: resource.key,
        origin: resource.origin,
        service: resource.service,
        type: resource.type,
        request: resource.request,
        dependsOn: resource.dependsOn,
      })),
      files: composition.files.map((file) => {
        const text = textOf(file.bytes);
        return {
          path: file.path,
          origin: file.origin,
          sizeBytes: file.bytes.byteLength,
          sha256: file.sha256,
          encoding: text === null ? 'base64' : 'utf8',
          conflicts: file.conflicts,
          ...(withContents
            ? {
                content: text ?? Buffer.from(file.bytes).toString('base64'),
              }
            : {}),
        };
      }),
      inputsSha256: composition.inputsSha256,
      outputSha256: composition.outputSha256,
    };
  }

  /**
   * A composition for a provisioning plan: the root (with its display
   * name), the composition, and the root's `spec.setup` with its title and
   * instructions rendered over the root's merged parameters.
   */
  async composeForPlan(
    organizationId: string,
    source: ApiTypes.RenderRequest['source'],
    parameters: Record<string, unknown>,
  ): Promise<PlanComposition> {
    const root = await this.root(organizationId, source);
    const renderer = new Renderer();
    try {
      const composition = await compose(
        this.offer(scopeOf(root, organizationId)),
        renderer,
        root,
        parameters,
      );
      const manifest = (await this.load(root)).manifest;
      const spec = manifest?.spec as { setup?: ApiTypes.SetupSpec } | undefined;
      let setup: PlanComposition['setup'] = null;
      if (spec?.setup) {
        const [title, instructions] = await renderer.render({
          partials: {},
          refBase: '',
          root: composition.nodes[0].parameters,
          items: [
            {
              name: 'archeion.yaml#spec.setup.title',
              template: spec.setup.title,
              context: composition.nodes[0].parameters,
            },
            {
              name: 'archeion.yaml#spec.setup.instructions',
              template: spec.setup.instructions,
              context: composition.nodes[0].parameters,
            },
          ],
        });
        const problems = [
          ['archeion.yaml#spec.setup.title', title],
          ['archeion.yaml#spec.setup.instructions', instructions],
        ].flatMap(([path, result]) =>
          typeof result === 'object' && 'error' in result
            ? [{ path: path as string, message: result.error }]
            : [],
        );
        if (problems.length > 0) {
          throw new CompositionError(
            'RENDER_FAILED',
            problems,
            'The setup task doesn’t render.',
          );
        }
        setup = {
          title: ('text' in title ? title.text : '').trim(),
          instructions: 'text' in instructions ? instructions.text : '',
          agent: spec.setup.agent ?? null,
        };
      }
      return {
        root: {
          ...root,
          displayName: manifest?.metadata.displayName ?? null,
        },
        composition,
        setup,
      };
    } catch (error) {
      throw asProblem(error);
    } finally {
      await renderer.close();
    }
  }

  /** The files as one zip in the project, with the caller's token. */
  private async keep(
    organizationId: string,
    projectId: string,
    root: CatalogVersion,
    composition: Composition,
    callerToken: string,
  ): Promise<ApiTypes.RenderArchive> {
    // Resources are made by a provisioning plan: a zip holds only the files.
    if (composition.files.length === 0) {
      throw new ProblemException(
        409,
        'RENDER_FAILED',
        `${root.name}@${root.version} makes no files to keep.`,
        { problems: [] },
      );
    }
    const zip = zipPackage(
      new Map(composition.files.map((file) => [file.path, file.bytes])),
    );
    const checksum = sha256(zip);
    const fileName = `${root.name}-${root.version}.zip`;
    const { fileId } = await this.store.putInProject(
      organizationId,
      projectId,
      fileName,
      zip,
      checksum,
      callerToken,
    );
    return {
      fileId,
      projectId,
      fileName,
      sizeBytes: zip.byteLength,
      sha256: checksum,
    };
  }

  /** The version composed: by ID (any status, the organization's; a shared one published or deprecated), or a ref's highest published version. */
  private async root(
    organizationId: string,
    source: ApiTypes.RenderRequest['source'],
  ): Promise<StoredVersion> {
    if ((source.versionId === undefined) === (source.ref === undefined)) {
      throw new BadRequestException(
        'source: exactly one of versionId and ref.',
      );
    }
    if (source.versionId !== undefined) {
      const { version, item } = await this.versions.findInOrganization(
        organizationId,
        source.versionId,
      );
      return this.toVersion(version, item.name);
    }
    const ref = parseRef(source.ref as string);
    if (!ref) {
      throw new BadRequestException(
        'source.ref: template:<name>@<range> or starter-kit:<name>@<range>.',
      );
    }
    const offered = await this.offer({
      scope: organizationId,
      viaShares: true,
    }).versions(ref.kind, ref.name);
    const chosen = highestSatisfying(
      offered.filter((v) => v.status === 'published').map((v) => v.version),
      ref.range,
    );
    const version = offered.find((v) => v.version === chosen);
    if (!version) {
      throw new NotFoundException(
        `No published version of ${ref.kind} ${ref.name} satisfies ${ref.range}.`,
      );
    }
    return version as StoredVersion;
  }

  private offer({
    scope,
    viaShares,
  }: {
    scope: string;
    viaShares: boolean;
  }): CompositionCatalog {
    return {
      versions: async (kind, name) => {
        const item = await this.catalog.findOffered(
          kindOfRef(kind),
          scope,
          name,
          viaShares,
        );
        if (!item) return [];
        const found = await this.versions.offered(item.id);
        return found.map((entity) => this.toVersion(entity, item.name));
      },
      load: (version) => this.load(version),
    };
  }

  private toVersion(entity: CatalogVersionEntity, name: string): StoredVersion {
    return {
      scope: entity.organizationId,
      versionId: entity.id,
      kind: refKind(entity.kind),
      name,
      version: entity.version,
      status: entity.status,
      sha256: entity.packageSha256,
      fileId: entity.packageFileId,
    };
  }

  /** A package read from Loculus and checked again; kept by checksum. */
  private async load(version: CatalogVersion): Promise<PackageCheck> {
    const cached = this.packages.get(version.sha256);
    if (cached) {
      this.packages.delete(version.sha256);
      this.packages.set(version.sha256, cached);
      return cached;
    }
    const { fileId, scope } = version as Partial<StoredVersion>;
    if (!fileId || !scope) {
      throw new ServiceUnavailableException(
        `The package of ${version.name}@${version.version} can't be found.`,
      );
    }
    const zip = await this.catalogPackages.get(scope, fileId);
    if (sha256(zip) !== version.sha256) {
      throw new ServiceUnavailableException(
        `The package of ${version.name}@${version.version} doesn't match its checksum.`,
      );
    }
    const check = checkPackage(
      [...unzipPackage(zip)].map(([path, bytes]) => ({
        path,
        content: Buffer.from(bytes).toString('base64'),
        encoding: 'base64' as const,
      })),
    );
    if (check.problems.length > 0) {
      throw new ServiceUnavailableException(
        `The package of ${version.name}@${version.version} can't be read again: ${check.problems[0].message}`,
      );
    }
    if (this.packages.size >= CACHED_PACKAGES) {
      this.packages.delete(this.packages.keys().next().value as string);
    }
    this.packages.set(version.sha256, check);
    return check;
  }
}
