/**
 * Registers the examples (`../examples/`, `../../docs/archeion.md`, Examples)
 * in an organization's catalog, against a running Archeion: each folder's
 * template or starter kit created when it isn't there, its version added
 * (left alone when that version exists already) and published.
 *
 *   ARCHEION_TOKEN=<an owner's or admin's access token> \
 *   ORGANIZATION_ID=<uuid> pnpm seed [--draft]
 *
 * `ARCHEION_URL` defaults to http://localhost:3020. With `--draft` versions
 * are left as drafts (members may add them; publishing needs an owner or
 * admin, `org:template:publish`). Packages are sent as they are, text as
 * UTF-8 and anything else as base64.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));

interface Item {
  id: string;
  name: string;
}

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(directory, entry.name))
      : [join(directory, entry.name)],
  );
}

function packageOf(directory: string) {
  return files(directory)
    .sort()
    .map((path) => {
      const bytes = readFileSync(path);
      let text: string | null;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        text = null;
      }
      return text === null
        ? {
            path: relative(directory, path),
            content: bytes.toString('base64'),
            encoding: 'base64',
          }
        : { path: relative(directory, path), content: text };
    });
}

async function main() {
  const url = (process.env.ARCHEION_URL ?? 'http://localhost:3020').replace(
    /\/+$/,
    '',
  );
  const token = process.env.ARCHEION_TOKEN;
  const organizationId = process.env.ORGANIZATION_ID;
  if (!token || !organizationId) {
    throw new Error('Set ARCHEION_TOKEN and ORGANIZATION_ID.');
  }
  const draft = process.argv.includes('--draft');
  const base = `${url}/v1/organizations/${organizationId}`;

  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const json: unknown = text ? JSON.parse(text) : null;
    return { status: response.status, json };
  };

  // Templates before starter kits: publishing a kit resolves its dependencies.
  const isKit = (name: string) =>
    /^kind:\s*StarterKit\s*$/m.test(
      readFileSync(join(EXAMPLES, name, 'archeion.yaml'), 'utf8'),
    );
  const names = readdirSync(EXAMPLES).sort();
  for (const name of [
    ...names.filter((n) => !isKit(n)),
    ...names.filter(isKit),
  ]) {
    const directory = join(EXAMPLES, name);
    const files = packageOf(directory);
    const manifest = parse(
      readFileSync(join(directory, 'archeion.yaml'), 'utf8'),
    ) as {
      kind: 'Template' | 'StarterKit';
      metadata: { name: string; version: string };
      spec: { resource?: unknown };
    };
    const kind = manifest.kind === 'Template' ? 'templates' : 'starter-kits';
    const { name: itemName, version } = manifest.metadata;

    const listed = await call('GET', `/${kind}?name=${itemName}&status=all`);
    if (listed.status !== 200) {
      throw new Error(
        `Listing ${kind}: ${listed.status} ${JSON.stringify(listed.json)}`,
      );
    }
    let item = (listed.json as { items: Item[] }).items[0];
    if (!item) {
      const created = await call(
        'POST',
        `/${kind}`,
        kind === 'templates'
          ? {
              name: itemName,
              type: manifest.spec.resource ? 'resource' : 'files',
            }
          : { name: itemName },
      );
      if (created.status !== 201) {
        throw new Error(
          `Creating ${itemName}: ${created.status} ${JSON.stringify(created.json)}`,
        );
      }
      item = created.json as Item;
    }

    const added = await call('POST', `/${kind}/${item.id}/versions`, { files });
    const problem = added.json as { code?: string; problems?: unknown[] };
    if (added.status === 409 && problem.code === 'CATALOG_VERSION_TAKEN') {
      console.log(`· ${itemName}@${version} is there already`);
      continue;
    }
    if (added.status !== 201) {
      throw new Error(
        `Adding ${itemName}@${version}: ${added.status} ${JSON.stringify(added.json, null, 2)}`,
      );
    }
    const versionId = (added.json as { id: string }).id;
    if (draft) {
      console.log(`✓ ${itemName}@${version} (draft ${versionId})`);
      continue;
    }
    const published = await call(
      'POST',
      `/${kind}/${item.id}/versions/${versionId}/publish`,
    );
    if (published.status !== 200) {
      throw new Error(
        `Publishing ${itemName}@${version}: ${published.status} ${JSON.stringify(published.json)}`,
      );
    }
    console.log(`✓ ${itemName}@${version} published (${versionId})`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
