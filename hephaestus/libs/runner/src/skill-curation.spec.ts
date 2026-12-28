import { proposalProblem, type SkillProposal } from './skill-curation.js';

const proposal = (overrides: Partial<SkillProposal> = {}): SkillProposal => ({
  skillName: 'triage',
  agentId: '0193a1b2-c3d4-7e5f-8a9b-000000000001',
  candidateId: null,
  rationale: 'It kept failing.',
  files: [{ path: 'SKILL.md', content: '---\nname: triage\n---\n' }],
  ...overrides,
});

describe('proposalProblem', () => {
  it('takes a skill with a SKILL.md and relative paths', () => {
    expect(proposalProblem(proposal())).toBeNull();
    expect(
      proposalProblem(
        proposal({
          files: [
            { path: 'SKILL.md', content: 'x' },
            { path: 'scripts/run.sh', content: 'echo' },
          ],
        }),
      ),
    ).toBeNull();
  });

  it.each([
    [{ skillName: 'Triage' }, 'lowercase'],
    [{ files: [] }, '1 to 100'],
    [{ files: [{ path: 'notes.md', content: 'x' }] }, 'SKILL.md'],
    [{ files: [{ path: '../SKILL.md', content: 'x' }] }, 'relative path'],
    [{ files: [{ path: '/SKILL.md', content: 'x' }] }, 'relative path'],
    [
      {
        files: [
          { path: 'SKILL.md', content: 'x' },
          { path: 'SKILL.md', content: 'y' },
        ],
      },
      'twice',
    ],
    [
      { files: [{ path: 'SKILL.md', content: 'x'.repeat(1024 * 1024 + 1) }] },
      '1 MiB',
    ],
    [{ rationale: '  ' }, 'why'],
  ] as const)('refuses %o', (overrides, problem) => {
    expect(
      proposalProblem(proposal(overrides as Partial<SkillProposal>)),
    ).toContain(problem);
  });
});
