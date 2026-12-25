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

describe('the examples', () => {
  it('are every folder in examples/, each a valid package', () => {
    const names = readdirSync(EXAMPLES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(names).toEqual([
      'laravel-application',
      'laravel-feature',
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
});
