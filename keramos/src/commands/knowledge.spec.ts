import { MemoryTokenStore } from '../auth/token-store.js';
import { FakePistis } from '../testing/fake-pistis.js';
import { FakePolis } from '../testing/fake-polis.js';
import { FakeServices } from '../testing/fake-services.js';
import { Sandbox } from '../testing/sandbox.js';

const ACME = '0193c0de-0000-7000-8000-000000000001';
const PLATFORM = '0193c0de-0000-7000-8000-0000000000a1';
const OTHER = '0193c0de-0000-7000-8000-0000000000a2';

describe('knowledge', () => {
  let pistis: FakePistis;
  let polis: FakePolis;
  let services: FakeServices;
  let sandbox: Sandbox;

  beforeEach(async () => {
    pistis = await new FakePistis().start();
    polis = await new FakePolis(pistis).start();
    services = await new FakeServices().start();
    polis.add({ id: ACME, name: 'Acme', slug: 'acme' }, ['owner']);
    polis.addProject(ACME, {
      id: PLATFORM,
      name: 'Platform team',
      slug: 'platform-team',
    });
    sandbox = new Sandbox();
    sandbox.tokenStore = new MemoryTokenStore();
    sandbox.openBrowser = (url) => pistis.browser(url);
    await sandbox.run('config', 'set', 'services.pistis.url', pistis.url);
    await sandbox.run('config', 'set', 'services.polis.url', polis.url);
    for (const service of ['seshat', 'loculus'])
      await sandbox.run(
        'config',
        'set',
        `services.${service}.url`,
        services.url,
      );
    expect((await sandbox.run('account', 'login')).code).toBe(0);
    expect((await sandbox.run('organization', 'use', 'acme')).code).toBe(0);
    expect((await sandbox.run('project', 'use', 'platform-team')).code).toBe(0);
  });

  afterEach(async () => {
    await services.stop();
    await polis.stop();
    await pistis.stop();
  });

  const item = (fields: {
    title: string;
    body: string;
    type?: string;
    status?: string;
    projectId?: string;
  }) =>
    services.items.push({
      id: crypto.randomUUID(),
      projectId: PLATFORM,
      type: 'fact',
      status: 'accepted',
      tags: [],
      ...fields,
    });

  it("searches the current project's knowledge", async () => {
    item({ title: 'Deploys', body: 'We deploy on Tuesdays.' });
    item({ title: 'Database', body: 'Postgres only.', type: 'decision' });
    item({ title: 'Idea', body: 'Deploy daily?', status: 'proposed' });
    item({ title: 'Elsewhere', body: 'Deploy there.', projectId: OTHER });

    const found = await sandbox.run(
      'knowledge',
      'search',
      'how',
      'we',
      'deploy',
    );
    expect(found.code).toBe(0);
    expect(found.stdout).toContain(
      'Deploys (fact, accepted, version 1; keyword)',
    );
    expect(found.stdout).toContain('  > We deploy on Tuesdays.');
    expect(found.stdout).not.toContain('Idea');
    expect(found.stdout).not.toContain('Elsewhere');
    expect(found.stdout).toContain('Searched by keywords only');

    const proposed = await sandbox.run(
      '--output',
      'json',
      'knowledge',
      'search',
      'deploy',
      '--proposed',
    );
    expect(
      JSON.parse(proposed.stdout).results.map(
        (r: { item: { title: string } }) => r.item.title,
      ),
    ).toEqual(['Deploys', 'Idea']);

    const typed = await sandbox.run(
      'knowledge',
      'search',
      '--type',
      'decision',
      '--',
      'postgres',
      'deploy',
    );
    expect(typed.stdout).toContain('Database');
    expect(typed.stdout).not.toContain('Deploys');

    const bad = await sandbox.run(
      'knowledge',
      'search',
      '--type',
      'rumour',
      '--',
      'x',
    );
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain('No knowledge type "rumour"');
    const nothing = await sandbox.run('knowledge', 'search', 'kubernetes');
    expect(nothing.stdout).toContain(
      "Nothing in platform-team's knowledge matches.",
    );
  });

  it('ingests a document: declared, uploaded, completed in Loculus, then given to Seshat', async () => {
    sandbox.write('work/docs/architecture.md', '# Architecture\n\nServices.\n');
    const ingested = await sandbox.run(
      'knowledge',
      'ingest',
      'docs/architecture.md',
      '--title',
      'Architecture',
      '--tag',
      'design',
      'overview',
    );
    expect(ingested.code).toBe(0);
    expect(ingested.stdout).toContain(
      "Added architecture.md to platform-team's knowledge as Architecture",
    );
    expect(ingested.stdout).toContain('indexes it in the background (pending)');
    const [file] = [...services.files.values()];
    expect(file).toMatchObject({
      projectId: PLATFORM,
      fileName: 'architecture.md',
      contentType: 'text/markdown',
      sizeBytes: 26,
      status: 'available',
    });
    expect(services.items).toMatchObject([
      {
        type: 'document',
        title: 'Architecture',
        tags: ['design', 'overview'],
        fileId: file!.id,
      },
    ]);

    // A type Seshat can't read is kept, and said.
    sandbox.write('work/blob.bin', 'binary');
    const blob = await sandbox.run(
      '--output',
      'json',
      'knowledge',
      'ingest',
      'blob.bin',
    );
    expect(blob.code).toBe(0);
    expect(JSON.parse(blob.stdout).document.indexing.status).toBe(
      'unsupported',
    );

    const missing = await sandbox.run('knowledge', 'ingest', 'nope.md');
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain("Can't read nope.md");
  });
});
