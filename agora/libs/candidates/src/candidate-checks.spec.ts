import { checkRevision } from './candidate-checks.js';

const skillMd = (body = '') =>
  `---\nname: code-review\ndescription: Reviews a change\n---\n\n${body}\n`;
const subject = { name: 'code-review', nameTaken: false, skillArchived: false };

describe('checkRevision', () => {
  it('passes a clean folder, with its description', () => {
    const checked = checkRevision(
      [
        {
          path: 'SKILL.md',
          content: skillMd('Run the tests in /workspace/repo first.'),
        },
      ],
      subject,
    );
    expect(checked.checks).toEqual({ errors: [], warnings: [] });
    expect(checked.description).toBe('Reviews a change');
  });

  it('fails a folder that is no skill, a taken name and an archived skill', () => {
    const checked = checkRevision([{ path: 'README.md', content: 'x' }], {
      name: 'code-review',
      nameTaken: true,
      skillArchived: true,
    });
    expect(checked.checks.errors.map((check) => check.code)).toEqual([
      'invalid_folder',
      'name_taken',
      'skill_unavailable',
    ]);
  });

  it('fails credentials and warns about the network, paths and project facts', () => {
    const checked = checkRevision(
      [
        { path: 'SKILL.md', content: skillMd() },
        { path: 'scripts/a.sh', content: 'export API_KEY=abcdefgh12345678\n' },
        {
          path: 'scripts/b.sh',
          content: 'curl https://example.com/x\ncat /etc/hosts\n',
        },
        { path: 'notes.md', content: 'Ask ops@example.com\n' },
      ],
      subject,
    );
    expect(checked.checks.errors).toEqual([
      expect.objectContaining({ code: 'secret', path: 'scripts/a.sh' }),
    ]);
    expect(checked.checks.warnings.map((w) => [w.code, w.path])).toEqual([
      ['network', 'scripts/b.sh'],
      ['outside_workspace', 'scripts/b.sh'],
      ['project_fact', 'notes.md'],
    ]);
  });
});
