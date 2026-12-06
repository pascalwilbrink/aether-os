import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { findBasePolicies } from './base-policies.js';
import { OpaCli } from './opa-cli.js';
import type { RegoSource } from './rego-toolchain.js';

const run = promisify(execFile);

// The `opa` binary (CI installs it; locally OPA_PATH or PATH).
const opaPath = process.env.OPA_PATH ?? 'opa';
const basePolicies = findBasePolicies();
const opa = new OpaCli({ opaPath, timeoutMs: 30_000, basePolicies });

const denyShell: RegoSource = {
  path: 'tool_call.rego',
  content: `package policy.tool_call

default decision := {"decision": "allow"}

decision := {"decision": "deny", "reason": "No shell."} if {
	input.tool_name in data.policy.params.denied
}
`,
};

const denyShellTest: RegoSource = {
  path: 'tool_call_test.rego',
  content: `package policy.tool_call_test

import data.policy.tool_call

test_shell_denied if {
	tool_call.decision.decision == "deny" with input as {"tool_name": "shell"}
		with data.policy.params.denied as ["shell"]
}
`,
};

describe('OpaCli', () => {
  it('passes the base policies’ own tests', async () => {
    const { stdout } = await run(opaPath, ['test', basePolicies]);
    expect(stdout).toContain('PASS');
  });

  describe('check', () => {
    it('passes a set that compiles, passes its tests and answers decisions', async () => {
      await expect(
        opa.check([denyShell, denyShellTest], { denied: ['shell'] }),
      ).resolves.toEqual([]);
    });

    it('refuses packages outside policy, and policy.params', async () => {
      const problems = await opa.check(
        [
          { path: 'a.rego', content: 'package aether.aps.input\n\nx := 1\n' },
          { path: 'b.rego', content: 'package policy.params\n\nx := 1\n' },
        ],
        {},
      );
      expect(problems.map((problem) => [problem.stage, problem.path])).toEqual([
        ['rules', 'a.rego'],
        ['rules', 'b.rego'],
      ]);
    });

    it('refuses reading data outside data.policy', async () => {
      const problems = await opa.check(
        [
          {
            path: 'a.rego',
            content:
              'package policy.lib\n\nimport data.aether.index\n\nx := index\n',
          },
          {
            path: 'b.rego',
            content:
              'package policy.other\n\ny := data["aether"]\n\nz := data\n',
          },
          {
            path: 'c.rego',
            content:
              'package policy.third\n\nw := data.policy.params[data.aether.x]\n',
          },
        ],
        {},
      );
      expect(problems.map((problem) => problem.path)).toEqual([
        'a.rego',
        'b.rego',
        'b.rego',
        'c.rego',
      ]);
      expect(problems.every((problem) => problem.stage === 'rules')).toBe(true);
    });

    it('refuses what doesn’t compile strictly, with its place', async () => {
      const problems = await opa.check(
        [
          {
            path: 'lib/a.rego',
            content: 'package policy.lib\n\nx if {\n\ty := 1\n}\n',
          },
        ],
        {},
      );
      expect(problems).toEqual([
        expect.objectContaining({
          stage: 'compile',
          path: 'lib/a.rego',
          row: 4,
        }),
      ]);
    });

    it('refuses builtins that reach the network or OPA’s configuration', async () => {
      const problems = await opa.check(
        [
          {
            path: 'a.rego',
            content:
              'package policy.input\n\ndecision := {"decision": "allow", "x": opa.runtime()}\n',
          },
        ],
        {},
      );
      expect(problems[0]).toMatchObject({ stage: 'compile', path: 'a.rego' });
      expect(problems[0].message).toContain('opa.runtime');
    });

    it('refuses failing tests', async () => {
      const problems = await opa.check(
        [
          denyShell,
          {
            path: 'tool_call_test.rego',
            content: denyShellTest.content.replace('"deny"', '"allow"'),
          },
        ],
        {},
      );
      expect(problems).toEqual([
        expect.objectContaining({
          stage: 'test',
          path: 'tool_call_test.rego',
          message: 'test_shell_denied failed',
        }),
      ]);
    });

    it('refuses a point that answers something other than an APS decision', async () => {
      const problems = await opa.check(
        [
          {
            path: 'a.rego',
            content: 'package policy.output\n\ndecision := "allow"\n',
          },
        ],
        {},
      );
      expect(problems).toEqual([
        expect.objectContaining({ stage: 'evaluate' }),
      ]);
      expect(problems[0].message).toContain('data.policy.output.decision');
    });

    it('checks model decisions: allow, audit or deny only', async () => {
      const euOnly = {
        path: 'model.rego',
        content: `package policy.model

decision := {"decision": "deny", "reason": "EU models only."} if not input.model.provider in {"mistral"}
`,
      };
      await expect(opa.check([euOnly], {})).resolves.toEqual([]);
      const problems = await opa.check(
        [
          {
            path: 'model.rego',
            content:
              'package policy.model\n\ndecision := {"decision": "redact", "redactions": [{"field": "model", "strategy": "mask"}]}\n',
          },
        ],
        {},
      );
      expect(problems).toEqual([
        expect.objectContaining({ stage: 'evaluate' }),
      ]);
      expect(problems[0].message).toContain('allow, audit or deny');
    });

    it('checks approval decisions: allow, audit or require_approval only', async () => {
      const mainNeedsApproval = {
        path: 'approval.rego',
        content: `package policy.approval

default decision := {"decision": "allow"}

decision := {"decision": "require_approval", "reason": "Main needs a person."} if input.artifact.base_branch == "main"
`,
      };
      await expect(opa.check([mainNeedsApproval], {})).resolves.toEqual([]);
      const problems = await opa.check(
        [
          {
            path: 'approval.rego',
            content:
              'package policy.approval\n\ndecision := {"decision": "deny"}\n',
          },
        ],
        {},
      );
      expect(problems).toEqual([
        expect.objectContaining({ stage: 'evaluate' }),
      ]);
      expect(problems[0].message).toContain('allow, audit or require_approval');
    });

    it('refuses a point that errors when evaluated', async () => {
      const problems = await opa.check(
        [
          {
            path: 'a.rego',
            content: `package policy.input

decision := {"decision": "allow"} if count(input.messages) > 0

decision := {"decision": "deny"} if count(input.messages) > 1
`,
          },
        ],
        {},
      );
      expect(problems[0]).toMatchObject({ stage: 'evaluate', path: 'a.rego' });
      expect(problems[0].message).toContain('input:');
    });
  });

  describe('build', () => {
    let directory: string;

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'themis-bundle-test-'));
    });

    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it('builds a bundle in which each version decides in its own namespace', async () => {
      const bundle = await opa.build({
        revision: 'rev-1',
        versions: [
          {
            key: 'v_one',
            modules: [denyShell, denyShellTest],
            params: { denied: ['shell'] },
          },
        ],
        data: {
          index: {
            v_one: {
              organization_id: 'org-1',
              policy_set_id: 'set-1',
              version: 1,
            },
          },
          scopes: { organizations: { 'org-1': ['v_one'] }, projects: {} },
        },
      });
      const file = join(directory, 'bundle.tar.gz');
      await writeFile(file, bundle);
      const evaluate = async (organizationId: string) => {
        const input = join(directory, `${organizationId}.json`);
        await writeFile(
          input,
          JSON.stringify({
            tool_name: 'shell',
            arguments: {},
            metadata: { organization_id: organizationId },
          }),
        );
        const { stdout } = await run(opaPath, [
          'eval',
          '--format',
          'json',
          '--bundle',
          file,
          '--input',
          input,
          'data.aether.aps.tool_call.decision',
        ]);
        return (
          JSON.parse(stdout) as {
            result: { expressions: { value: unknown }[] }[];
          }
        ).result[0].expressions[0].value;
      };
      await expect(evaluate('org-1')).resolves.toEqual({
        decision: 'deny',
        reason: 'No shell.',
        policy_id: 'themis:set-1/v1',
      });
      await expect(evaluate('org-2')).resolves.toEqual({ decision: 'allow' });
    });
  });
});
