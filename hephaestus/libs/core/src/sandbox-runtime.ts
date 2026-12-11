import type { Env } from './config/env.js';

/** Injection token of the `SandboxLimits` (from `SANDBOX_*`). */
export const SANDBOX_LIMITS = Symbol('SANDBOX_LIMITS');

/** What agent versions may choose for their sandboxes (`SANDBOX_*`). */
export interface SandboxLimits {
  /** `SANDBOX_IMAGE`: the default, always allowed. */
  defaultImage: string;
  /** `SANDBOX_IMAGES`: the others allowed. */
  images: readonly string[];
  maxMemoryMb: number;
  maxWorkspaceMb: number;
}

/** The sandbox settings of an agent version's runtime. */
export interface SandboxRuntime {
  sandboxImage?: string;
  sandboxMemoryMb?: number;
  sandboxWorkspaceMb?: number;
}

export function sandboxLimitsOf(
  get: <K extends keyof Env>(key: K) => Env[K],
): SandboxLimits {
  return {
    defaultImage: get('SANDBOX_IMAGE'),
    images: get('SANDBOX_IMAGES'),
    maxMemoryMb: get('SANDBOX_MAX_MEMORY_MB'),
    maxWorkspaceMb: get('SANDBOX_MAX_WORKSPACE_MB'),
  };
}

/**
 * What's wrong with an agent version's sandbox settings, every problem, or
 * none: an image Hephaestus doesn't allow (exact references, so a version
 * can't name a tag or registry an operator didn't choose), or sizes past
 * its maxima. Checked when Agora creates a version and again when a run
 * provisions its sandbox (the limits may have changed since).
 */
export function sandboxRuntimeProblems(
  runtime: SandboxRuntime,
  limits: SandboxLimits,
): string[] {
  const problems: string[] = [];
  const image = runtime.sandboxImage;
  if (
    image !== undefined &&
    image !== limits.defaultImage &&
    !limits.images.includes(image)
  ) {
    problems.push(
      `Sandbox image ${image} isn't one Hephaestus allows (${[limits.defaultImage, ...limits.images].join(', ')}).`,
    );
  }
  if (
    runtime.sandboxMemoryMb !== undefined &&
    runtime.sandboxMemoryMb > limits.maxMemoryMb
  ) {
    problems.push(
      `Sandbox memory ${runtime.sandboxMemoryMb} MiB is more than the ${limits.maxMemoryMb} MiB allowed.`,
    );
  }
  if (
    runtime.sandboxWorkspaceMb !== undefined &&
    runtime.sandboxWorkspaceMb > limits.maxWorkspaceMb
  ) {
    problems.push(
      `Sandbox workspace ${runtime.sandboxWorkspaceMb} MiB is more than the ${limits.maxWorkspaceMb} MiB allowed.`,
    );
  }
  return problems;
}
