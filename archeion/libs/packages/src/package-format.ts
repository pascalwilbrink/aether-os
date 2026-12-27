/**
 * The package format (`../../docs/archeion.md`, Templates): what a package
 * may hold and how large it may be. Refused when a version is created or
 * changed (`PACKAGE_INVALID`).
 */

/** The manifest's `apiVersion`. */
export const API_VERSION = 'archeion.aether-os.dev/v1';
/** The package format this Archeion reads, matched against `requires.archeion`. */
export const FORMAT_VERSION = '1.0.0';
/** The manifest's path in every package. */
export const MANIFEST_PATH = 'archeion.yaml';

export const LIMITS = {
  files: 500,
  totalBytes: 10 * 1024 * 1024,
  pathLength: 255,
  manifestBytes: 64 * 1024,
  schemaBytes: 64 * 1024,
  renderedFileBytes: 1024 * 1024,
} as const;

/** One problem with a package: where, and what. */
export interface PackageProblem {
  /**
   * A file (`templates/README.md.hbs`), a place in the manifest
   * (`archeion.yaml#spec.files.source`), a dependency
   * (`dependencies.lead`); empty for the package as a whole.
   */
  path: string;
  message: string;
}

/** The resources a template may render, for now (Resource types). */
export const RESOURCE_TYPES: Readonly<Record<string, readonly string[]>> = {
  polis: ['department', 'team', 'project'],
  agora: ['agent', 'skill', 'council'],
  kairos: ['automation', 'workflow'],
  hephaestus: ['task-template'],
  ergon: ['work-template'],
  themis: ['policy-set'],
  episteme: ['resource'],
};
