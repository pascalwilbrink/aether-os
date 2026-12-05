/** A Rego file of a policy set version (`PolicyModule` in the spec). */
export interface RegoSource {
  path: string;
  content: string;
}

/** What OPA, or Themis's own rules, found wrong with a version. */
export interface PolicyProblem {
  /**
   * `rules`: Themis's own (packages, what a module reads); `compile`:
   * `opa check`; `test`: the set's tests; `evaluate`: a point evaluated once.
   */
  stage: 'rules' | 'compile' | 'test' | 'evaluate';
  message: string;
  /** The module, when known. */
  path: string | null;
  row: number | null;
}

/** One policy set version as the bundle holds it. */
export interface BundledVersion {
  /** `v_<version ID without dashes>`: its namespace, `data.aether.sets.<key>`. */
  key: string;
  modules: RegoSource[];
  params: Record<string, unknown>;
}

export interface BundleContents {
  /** The bundle's revision (its manifest's, and the `ETag`). */
  revision: string;
  versions: BundledVersion[];
  /** Data under `data.aether` besides the versions' (scopes, index). */
  data: Record<string, unknown>;
}

/**
 * Rego, as Themis needs it: checking a version before it's published and
 * building the platform's bundle. An interface, so the `opa` binary stays
 * in one place (`OpaCli`).
 */
export abstract class RegoToolchain {
  /** Every problem with the version; none means it may be published. */
  abstract check(
    modules: readonly RegoSource[],
    params: Record<string, unknown>,
  ): Promise<PolicyProblem[]>;

  /** The gzipped bundle tarball (`opa build`). */
  abstract build(contents: BundleContents): Promise<Buffer>;
}

/**
 * The points a set can answer (`data.policy.<point>.decision`): APS's three
 * interception points (Hephaestus), `model` (Pylon, before every model
 * call; allow, audit or deny only) and `approval` (Hephaestus, before an
 * execution's artifacts are completed; allow, audit or require_approval).
 */
export const INTERCEPTION_POINTS = [
  'input',
  'tool_call',
  'output',
  'model',
  'approval',
] as const;
export type InterceptionPoint = (typeof INTERCEPTION_POINTS)[number];

/** A version's namespace key in the bundle. */
export function versionKey(versionId: string): string {
  return `v_${versionId.replaceAll('-', '')}`;
}

export function isTestModule(path: string): boolean {
  return path.endsWith('_test.rego');
}
