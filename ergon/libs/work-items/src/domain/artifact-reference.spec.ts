import {
  pullRequestKey,
  referenceProblems,
  taskArtifactTitle,
  toReference,
} from './artifact-reference.js';

describe('artifact references', () => {
  it('asks for what each kind needs and nothing else', () => {
    expect(referenceProblems({ kind: 'pull_request', number: 4 })).toEqual([
      { field: 'repository', detail: 'Required for a pull_request.' },
    ]);
    expect(
      referenceProblems({
        kind: 'file',
        fileId: 'f',
        url: 'https://example.com',
      }),
    ).toEqual([{ field: 'url', detail: 'Not taken by a file.' }]);
    expect(
      referenceProblems({
        kind: 'task_artifact',
        taskId: 't',
        artifactId: 'a',
      }),
    ).toEqual([]);
  });

  it('keys the same thing the same way', () => {
    expect(
      toReference({ kind: 'pull_request', repository: 'Acme/App', number: 7 }),
    ).toMatchObject({
      externalKey: 'github:acme/app#7',
      url: 'https://github.com/Acme/App/pull/7',
      defaultTitle: 'Acme/App#7',
    });
    expect(pullRequestKey('acme/APP', 7)).toBe('github:acme/app#7');
    expect(
      toReference({ kind: 'link', url: 'https://docs.example.com/a?b' }),
    ).toMatchObject({
      externalKey: 'url:https://docs.example.com/a?b',
      defaultTitle: 'docs.example.com',
      fileId: null,
    });
  });

  it("names a task's artifact after its kind", () => {
    expect(taskArtifactTitle('pull_request')).toBe('Pull request');
    expect(taskArtifactTitle('')).toBe("A task's artifact");
  });
});
