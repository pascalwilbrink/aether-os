import { describe, expect, it } from 'vitest';

import {
  sandboxRuntimeProblems,
  type SandboxLimits,
} from './sandbox-runtime.js';

const limits: SandboxLimits = {
  defaultImage: 'node:22-slim',
  images: ['ghcr.io/example/dev-sandbox:1'],
  maxMemoryMb: 8192,
  maxWorkspaceMb: 4096,
};

describe('sandboxRuntimeProblems', () => {
  it('allows no settings, the default image and the allowed ones', () => {
    expect(sandboxRuntimeProblems({}, limits)).toEqual([]);
    expect(
      sandboxRuntimeProblems({ sandboxImage: 'node:22-slim' }, limits),
    ).toEqual([]);
    expect(
      sandboxRuntimeProblems(
        {
          sandboxImage: 'ghcr.io/example/dev-sandbox:1',
          sandboxMemoryMb: 8192,
          sandboxWorkspaceMb: 4096,
        },
        limits,
      ),
    ).toEqual([]);
  });

  it('refuses other images, even another tag of an allowed one', () => {
    expect(
      sandboxRuntimeProblems(
        { sandboxImage: 'ghcr.io/example/dev-sandbox:latest' },
        limits,
      ),
    ).toEqual([expect.stringContaining('ghcr.io/example/dev-sandbox:latest')]);
  });

  it('refuses sizes past the maxima, with every problem', () => {
    expect(
      sandboxRuntimeProblems(
        { sandboxMemoryMb: 8193, sandboxWorkspaceMb: 4097 },
        limits,
      ),
    ).toEqual([
      expect.stringContaining('8193 MiB'),
      expect.stringContaining('4097 MiB'),
    ]);
  });
});
