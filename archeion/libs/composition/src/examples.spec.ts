import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkPackage,
  packageArchive,
  textOf,
  type PackageCheck,
} from '@archeion/packages';
import { Renderer } from '@archeion/rendering';

import { compose, type CatalogVersion } from './compose.js';

/** `archeion/examples/`: the packages `pnpm seed` registers. */
const EXAMPLES = fileURLToPath(new URL('../../../examples/', import.meta.url));

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(directory, entry.name))
      : [join(directory, entry.name)],
  );
}

/** An example's folder as a package, text as text and anything else as base64 (as the seed sends it). */
function example(name: string): PackageCheck {
  const directory = join(EXAMPLES, name);
  return checkPackage(
    files(directory).map((path) => {
      const bytes = new Uint8Array(readFileSync(path));
      const text = textOf(bytes);
      return text === null
        ? {
            path: relative(directory, path),
            content: Buffer.from(bytes).toString('base64'),
            encoding: 'base64' as const,
          }
        : { path: relative(directory, path), content: text };
    }),
  );
}

async function render(name: string, parameters: Record<string, unknown>) {
  const check = example(name);
  expect(check.problems).toEqual([]);
  const root: CatalogVersion = {
    versionId: '00000000-0000-4000-8000-000000000001',
    kind: check.kind === 'StarterKit' ? 'starter-kit' : 'template',
    name,
    version: check.version as string,
    status: 'draft',
    sha256: packageArchive(check).sha256,
  };
  const renderer = new Renderer();
  try {
    const result = await compose(
      {
        versions: () => Promise.resolve([]),
        load: () => Promise.resolve(check),
      },
      renderer,
      root,
      parameters,
    );
    return new Map(
      result.files.map((file) => [
        file.path,
        new TextDecoder().decode(file.bytes),
      ]),
    );
  } finally {
    await renderer.close();
  }
}

/** A kit composed with the other examples as its catalog: its resources. */
async function resources(name: string, parameters: Record<string, unknown>) {
  const checks = new Map<string, PackageCheck>();
  const version = (example: string, status: 'draft' | 'published') => {
    const check = checks.get(example) ?? exampleCheck(example);
    checks.set(example, check);
    return {
      versionId: `00000000-0000-4000-8000-${String(checks.size).padStart(12, '0')}`,
      kind:
        check.kind === 'StarterKit'
          ? ('starter-kit' as const)
          : ('template' as const),
      name: example,
      version: check.version as string,
      status,
      sha256: packageArchive(check).sha256,
    };
  };
  const root = version(name, 'draft');
  const renderer = new Renderer();
  try {
    return await compose(
      {
        versions: (_kind, item) =>
          Promise.resolve(
            readdirSync(EXAMPLES).includes(item)
              ? [version(item, 'published')]
              : [],
          ),
        load: (found) => Promise.resolve(checks.get(found.name)!),
      },
      renderer,
      root,
      parameters,
    );
  } finally {
    await renderer.close();
  }
}

function exampleCheck(name: string): PackageCheck {
  const check = example(name);
  expect({ name, problems: check.problems }).toEqual({ name, problems: [] });
  return check;
}

describe('the examples', () => {
  it('are every folder in examples/, each a valid package', () => {
    const names = readdirSync(EXAMPLES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(names).toEqual([
      'laravel-application',
      'laravel-feature',
      'laravel-feature-task',
      'laravel-project',
      'meeting-knowledge',
      'meeting-knowledge-agent',
      'meeting-knowledge-automation',
      'project-agent',
      'project-agent-agent',
      'project-agent-automation',
      'project-agent-skill',
      'release-review',
      'release-review-agent',
      'release-review-checklist',
      'release-review-council',
      'release-review-policy',
      'release-review-workflow',
      'setup-agent',
      'skill-curator',
      'skill-curator-agent',
      'skill-curator-skill',
      'skill-curator-task',
      'slidev-presentation',
    ]);
    for (const name of names) {
      expect({ name, problems: example(name).problems }).toEqual({
        name,
        problems: [],
      });
    }
  });

  it('laravel-application renders a Laravel skeleton in its namespace', async () => {
    const out = await render('laravel-application', {
      appName: 'Customer portal',
      namespace: 'Portal',
      database: 'pgsql',
      features: { queue: true },
      models: [{ name: 'support ticket', table: 'tickets' }],
      packages: [{ name: 'spatie/laravel-data', version: '^4.0' }],
    });
    expect([...out.keys()].sort()).toEqual([
      '.env.example',
      '.gitignore',
      'README.md',
      'app/Http/Controllers/Controller.php',
      'app/Models/SupportTicket.php',
      'app/Providers/AppServiceProvider.php',
      'artisan',
      'bootstrap/app.php',
      'bootstrap/providers.php',
      'composer.json',
      'config/app.php',
      'config/queue.php',
      'phpunit.xml',
      'public/index.php',
      'public/logo.svg',
      'resources/views/welcome.blade.php',
      'routes/console.php',
      'routes/web.php',
      'tests/TestCase.php',
    ]);
    const composer = JSON.parse(out.get('composer.json') as string);
    expect(composer).toMatchObject({
      name: 'acme/customer-portal',
      require: { php: '^8.3', 'spatie/laravel-data': '^4.0' },
      autoload: { 'psr-4': { 'Portal\\': 'app/' } },
    });
    expect(out.get('app/Providers/AppServiceProvider.php')).toContain(
      'namespace Portal\\Providers;',
    );
    expect(out.get('app/Models/SupportTicket.php')).toContain(
      "namespace Portal\\Models;\n\nuse Illuminate\\Database\\Eloquent\\Model;\n\nclass SupportTicket extends Model\n{\n    protected $table = 'tickets';",
    );
    expect(out.get('.env.example')).toContain(
      'DB_PORT=5432\nDB_DATABASE=customer_portal',
    );
    expect(out.get('.env.example')).toContain('QUEUE_CONNECTION=database');

    const plain = await render('laravel-application', { appName: 'Invoicing' });
    expect(plain.has('config/queue.php')).toBe(false);
    expect(plain.get('.env.example')).toContain(
      'DB_CONNECTION=sqlite\n# DB_DATABASE',
    );
  });

  it('laravel-feature renders a controller, service, repository, request, routes and test', async () => {
    const out = await render('laravel-feature', {
      feature: 'order line',
      fields: [
        { name: 'quantity', type: 'integer' },
        { name: 'price', type: 'decimal' },
        { name: 'note', required: false },
      ],
    });
    expect([...out.keys()].sort()).toEqual([
      'app/Http/Controllers/OrderLineController.php',
      'app/Http/Requests/StoreOrderLineRequest.php',
      'app/Repositories/OrderLineRepository.php',
      'app/Services/OrderLineService.php',
      'routes/order-line.php',
      'tests/Feature/OrderLineTest.php',
    ]);
    expect(out.get('app/Http/Controllers/OrderLineController.php')).toContain(
      'namespace App\\Http\\Controllers;\n\nuse App\\Http\\Requests\\StoreOrderLineRequest;\nuse App\\Services\\OrderLineService;',
    );
    expect(out.get('app/Http/Requests/StoreOrderLineRequest.php')).toContain(
      [
        "            'quantity' => ['required', 'integer'],",
        "            'price' => ['required', 'numeric'],",
        "            'note' => ['nullable', 'string'],",
      ].join('\n'),
    );
    expect(out.get('routes/order-line.php')).toContain(
      "Route::prefix('order-line')",
    );

    const custom = await render('laravel-feature', {
      feature: 'Invoice',
      routePrefix: 'billing/invoices',
      withTests: false,
    });
    expect(custom.has('tests/Feature/InvoiceTest.php')).toBe(false);
    expect(custom.get('routes/invoice.php')).toContain(
      "Route::prefix('billing/invoices')",
    );
  });

  it('slidev-presentation renders a Slidev app with the kit’s theme', async () => {
    const out = await render('slidev-presentation', {
      title: 'Quarterly review',
      author: 'Platform team',
      slides: [
        { title: 'Where we are', body: '- Shipped Archeion' },
        { title: 'Next' },
      ],
    });
    expect([...out.keys()].sort()).toEqual([
      '.gitignore',
      'README.md',
      'package.json',
      'slides.md',
    ]);
    const pkg = JSON.parse(out.get('package.json') as string);
    expect(pkg).toMatchObject({
      name: 'quarterly-review',
      dependencies: {
        '@slidev/cli': '^52.0.0',
        '@slidev/theme-seriph': 'latest',
      },
    });
    expect(out.get('slides.md')).toBe(
      [
        '---',
        'theme: seriph',
        'title: "Quarterly review"',
        'author: "Platform team"',
        'colorSchema: auto',
        'transition: slide-left',
        'mdc: true',
        '---',
        '',
        '# Quarterly review',
        '',
        'Platform team',
        '',
        '---',
        '',
        '# Where we are',
        '',
        '- Shipped Archeion',
        '',
        '---',
        '',
        '# Next',
        '',
      ].join('\n'),
    );
    const themed = await render('slidev-presentation', {
      title: 'Demo',
      themePackage: 'slidev-theme-acme',
    });
    expect(
      JSON.parse(themed.get('package.json') as string).dependencies,
    ).toHaveProperty('slidev-theme-acme');
    expect(themed.get('slides.md')).toContain('theme: slidev-theme-acme\n');
  });

  it('meeting-knowledge makes the agent, then the automation on final transcripts', async () => {
    const composed = await resources('meeting-knowledge', {
      modelProvider: 'ollama',
      model: 'llama3',
      instructions: 'Decisions about pricing matter most.',
    });
    expect(composed.files).toEqual([]);
    expect(
      composed.resources.map((r) => [r.key, r.service, r.type, r.dependsOn]),
    ).toEqual([
      ['agent', 'agora', 'agent', []],
      ['extract', 'kairos', 'automation', ['agent']],
    ]);
    const [agent, extract] = composed.resources.map((r) => r.request);
    expect(agent).toMatchObject({
      name: 'Meeting scribe',
      version: {
        model: { provider: 'ollama', model: 'llama3' },
        skills: [],
        runtime: { provider: 'mastra', sandboxRequired: false },
      },
    });
    const instructions = (agent.version as { instructions: string })
      .instructions;
    expect(instructions).toContain('read_transcript');
    expect(instructions).toContain('meetingId');
    expect(instructions).toContain('Decisions about pricing matter most.');
    expect(extract).toEqual({
      name: 'Meeting scribe on final transcripts',
      description:
        "Starts Meeting scribe on each final transcript of the project's meetings, to propose the knowledge in it.",
      trigger: {
        type: 'event',
        event: 'synaxis.transcript.finalized',
        when: { all: [{ not: { field: 'councilTookPart', equals: 'true' } }] },
      },
      action: {
        task: {
          agentId: '$ref:steps.agent.id',
          title: 'Knowledge from meeting {{meeting.id}}',
          instructions:
            'Propose the knowledge in meeting {{meeting.id}}, from its final\ntranscript {{transcript.id}} ({{transcript.segments}} segments,\nlanguage {{transcript.language}}).\n',
        },
        concurrency: { key: '{{meeting.id}}', policy: 'queue' },
      },
    });

    const mapped = await resources('meeting-knowledge', {
      agentName: 'Scribe',
      modelProvider: 'ollama',
      model: 'llama3',
      onlyMappedSpeakers: true,
    });
    expect(mapped.resources[1].request).toMatchObject({
      name: 'Scribe on final transcripts',
      trigger: {
        when: {
          all: [
            { not: { field: 'councilTookPart', equals: 'true' } },
            { not: { field: 'transcript.speakersMapped', equals: '0' } },
          ],
        },
      },
    });
  });

  it('project-agent makes the skill, then the agent pinning it, then its automation', async () => {
    const composed = await resources('project-agent', {
      agentName: 'Research assistant',
      purpose: 'Finds and sums up\nwhat the project knows.',
      instructions: 'Cite your sources.\nNever guess: say what you don’t know.',
      modelProvider: 'ollama',
      model: 'llama3',
    });
    expect(composed.files).toEqual([]);
    expect(
      composed.resources.map((r) => [r.key, r.service, r.type, r.dependsOn]),
    ).toEqual([
      ['skill', 'agora', 'skill', []],
      ['agent', 'agora', 'agent', ['skill']],
      ['work', 'kairos', 'automation', ['agent']],
    ]);
    const [skill, agent, work] = composed.resources.map((r) => r.request);
    expect(skill).toMatchObject({ name: 'research-assistant-work-items' });
    const files = skill.files as { path: string; content: string }[];
    expect(files.map((file) => file.path)).toEqual(['SKILL.md']);
    expect(files[0].content).toMatch(
      /^---\nname: research-assistant-work-items\ndescription: /,
    );
    expect(agent).toMatchObject({
      name: 'Research assistant',
      description: 'Finds and sums up\nwhat the project knows.',
      version: {
        model: { provider: 'ollama', model: 'llama3' },
        skills: [
          { name: '$ref:steps.skill.name', version: '1', enabled: true },
        ],
        runtime: {
          provider: 'mastra',
          executionMode: 'standard',
          sandboxRequired: false,
        },
      },
    });
    const instructions = (agent.version as { instructions: string })
      .instructions;
    expect(instructions).toContain(
      'Finds and sums up\nwhat the project knows.',
    );
    expect(instructions).toContain('Cite your sources.\nNever guess');
    expect(instructions).toContain(
      'follow the skill\nresearch-assistant-work-items',
    );
    expect(work).toEqual({
      name: 'Research assistant on assigned work',
      description:
        "Starts Research assistant on the work it's made responsible for in this project.",
      trigger: { type: 'ergon.work-assigned', agentId: '$ref:steps.agent.id' },
      action: {},
    });
  });

  it('skill-curator makes the skill, the curator pinning it, and the extraction template', async () => {
    const composed = await resources('skill-curator', {
      modelProvider: 'anthropic',
      model: 'strong',
    });
    expect(composed.files).toEqual([]);
    expect(
      composed.resources.map((r) => [r.key, r.service, r.type, r.dependsOn]),
    ).toEqual([
      ['skill', 'agora', 'skill', []],
      ['agent', 'agora', 'agent', ['skill']],
      ['extraction', 'hephaestus', 'task-template', ['agent']],
    ]);
    const [skill, agent, template] = composed.resources.map((r) => r.request);
    expect(skill).toMatchObject({ name: 'extracting-skills' });
    expect(agent).toMatchObject({
      name: 'Skill curator',
      version: {
        capabilities: ['skill_curation'],
        skills: [
          { name: '$ref:steps.skill.name', version: '1', enabled: true },
        ],
      },
    });
    expect(template).toMatchObject({
      name: 'Skill extraction',
      agentId: '$ref:steps.agent.id',
      title: 'Curate {{skill}} for {{agentName}}',
      inputs: [
        { name: 'agentId' },
        { name: 'agentName' },
        { name: 'skill' },
        { name: 'reason' },
        { name: 'candidateId' },
        { name: 'notes' },
      ],
      acceptanceCriteria: [
        {
          key: 'proposed',
          check: { type: 'artifact', primaryKind: 'json' },
        },
      ],
    });
  });

  it('laravel-project writes the skeleton and makes a task template whose tasks start from laravel-feature', async () => {
    const composed = await resources('laravel-project', {
      appName: 'Invoicing',
      namespace: 'Billing',
    });
    expect(composed.files.map((file) => file.path)).toContain('composer.json');
    expect(
      composed.resources.map((r) => [r.key, r.service, r.type, r.dependsOn]),
    ).toEqual([['features', 'hephaestus', 'task-template', []]]);
    const [template] = composed.resources.map((r) => r.request);
    expect(template).toMatchObject({
      name: 'New feature in Invoicing',
      title: 'Add {{feature}} to Invoicing',
      inputs: [{ name: 'feature' }, { name: 'details' }],
      scaffold: {
        ref: 'template:laravel-feature@^1',
        parameters: { feature: '{{feature}}', namespace: 'Billing' },
      },
    });
    expect(template.instructions).toContain(
      'Implement the feature {{feature}} in the Laravel application Invoicing.',
    );
  });

  it('release-review makes guardrails, agents pinning them, a council, a checklist and a workflow', async () => {
    const composed = await resources('release-review', {
      product: 'Invoicing',
      modelProvider: 'anthropic',
      model: 'a-model',
    });
    expect(composed.files).toEqual([]);
    expect(
      composed.resources.map((r) => [r.key, r.service, r.type, r.dependsOn]),
    ).toEqual([
      ['guard', 'themis', 'policy-set', []],
      ['lead', 'agora', 'agent', ['guard']],
      ['reviewer', 'agora', 'agent', ['guard']],
      ['council', 'agora', 'council', ['lead', 'reviewer']],
      ['checklist', 'episteme', 'resource', []],
      ['workflow', 'kairos', 'workflow', ['reviewer']],
    ]);
    const request = (key: string) =>
      composed.resources.find((r) => r.key === key)!.request;
    expect(request('guard')).toMatchObject({
      name: 'Invoicing release review',
      scope: 'agent',
      version: {
        params: { denied: ['execute_command', 'write_file', 'delete_file'] },
      },
    });
    expect(request('lead')).toMatchObject({
      name: 'Invoicing release lead',
      version: { policySetVersionId: '$ref:steps.guard.versionId' },
    });
    expect(request('council')).toMatchObject({
      key: 'invoicing-release-review',
      version: {
        facilitator: { agentId: '$ref:steps.lead.id' },
        members: [{ agentId: '$ref:steps.reviewer.id' }],
      },
    });
    expect(request('checklist')).toMatchObject({
      knowledgeType: 'procedure',
      title: 'Invoicing release checklist',
    });
    expect(request('checklist')).not.toHaveProperty('stewards');
    expect(request('workflow')).toMatchObject({
      name: 'Review a release of Invoicing',
      version: {
        definition: {
          start: 'review',
          steps: {
            review: { task: { agentId: '$ref:steps.reviewer.id' } },
            approve: { type: 'approval', timeout: 'P7D' },
          },
        },
      },
    });
  });

  it('project-agent with a sandbox, and without its automation', async () => {
    const composed = await resources('project-agent', {
      agentName: 'Builder',
      purpose: 'Builds what the work asks for.',
      modelProvider: 'ollama',
      model: 'llama3',
      sandbox: true,
      startOnAssignedWork: false,
    });
    expect(composed.resources.map((r) => r.key)).toEqual(['skill', 'agent']);
    expect(composed.resources[1].request).toMatchObject({
      version: {
        runtime: {
          executionMode: 'coding',
          sandboxRequired: true,
          networkAccess: 'restricted',
        },
      },
    });
  });

  it('setup-agent makes one agent with a sandbox and the registries', async () => {
    const composed = await resources('setup-agent', {
      modelProvider: 'ollama',
      model: 'llama3',
    });
    expect(composed.files).toEqual([]);
    expect(composed.resources).toHaveLength(1);
    expect(composed.resources[0]).toMatchObject({
      key: 'agent',
      service: 'agora',
      type: 'agent',
      request: {
        name: 'Setup agent',
        version: {
          model: { provider: 'ollama', model: 'llama3' },
          runtime: {
            executionMode: 'coding',
            sandboxRequired: true,
            networkAccess: 'restricted',
          },
        },
      },
    });
    const runtime = (
      composed.resources[0].request as { version: { runtime: object } }
    ).version.runtime;
    expect(runtime).not.toHaveProperty('sandboxImage');

    const php = await resources('setup-agent', {
      name: 'Laravel setup',
      modelProvider: 'ollama',
      model: 'llama3',
      sandboxImage: 'aether-os/sandbox-php',
    });
    expect(php.resources[0].request).toMatchObject({
      name: 'Laravel setup',
      version: { runtime: { sandboxImage: 'aether-os/sandbox-php' } },
    });
  });
});
