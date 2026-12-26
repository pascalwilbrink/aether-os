/**
 * The starter kit the flow makes a project from (`../docs/archeion.md`):
 * a builder agent (a resource template: Agora's create request with its
 * first version, on the flow's model, with a sandbox) and a kit with files
 * of its own that depends on it and names it as its setup task's agent.
 * Archeion checks them as it would any package.
 */
export interface PackageFile {
  path: string;
  content: string;
  encoding: 'utf8';
}

export const BUILDER_TEMPLATE = 'flow-builder';
export const KIT = 'flow-site';
/** The files the kit writes, relative to where the setup task puts them. */
export const KIT_FILES = ['README.md', 'docs/index.md'];

const file = (path: string, lines: string[]): PackageFile => ({
  path,
  content: lines.join('\n'),
  encoding: 'utf8',
});

const SCHEMA = JSON.stringify(
  {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    additionalProperties: false,
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 100 },
      tagline: { type: 'string', maxLength: 200, default: 'Made from a kit.' },
    },
  },
  null,
  2,
);

/** The builder agent's template, its version on the given model. */
export function builderTemplate(model: {
  provider: string;
  model: string;
}): PackageFile[] {
  return [
    file('archeion.yaml', [
      'apiVersion: archeion.aether-os.dev/v1',
      'kind: Template',
      'metadata:',
      `  name: ${BUILDER_TEMPLATE}`,
      '  version: 1.0.0',
      '  description: The agent that finishes a site the kit wrote.',
      'spec:',
      '  parameters:',
      '    schema: schema.json',
      '  resource:',
      '    service: agora',
      '    type: agent',
      '    key: builder',
      '    request: agent.yaml.hbs',
      '',
    ]),
    file('schema.json', [SCHEMA]),
    file('agent.yaml.hbs', [
      'name: "{{name}} builder"',
      'description: Finishes {{name}} from its scaffold.',
      'version:',
      '  instructions: Build on the files the kit wrote, then submit a short summary.',
      `  model: { provider: ${JSON.stringify(model.provider)}, model: ${JSON.stringify(model.model)}, maxTokens: 512 }`,
      '  capabilities: []',
      '  tools: []',
      '  skills: []',
      '  runtime: { provider: mastra, executionMode: coding, sandboxRequired: true }',
      '',
    ]),
  ];
}

/** The kit: its files, the builder agent, and the setup task it runs. */
export function kitPackage(): PackageFile[] {
  return [
    file('archeion.yaml', [
      'apiVersion: archeion.aether-os.dev/v1',
      'kind: StarterKit',
      'metadata:',
      `  name: ${KIT}`,
      '  version: 1.0.0',
      '  displayName: A site from the flow',
      'spec:',
      '  parameters:',
      '    schema: schema.json',
      '  files:',
      '    source: templates/',
      '    conflicts: refuse',
      '  dependencies:',
      '    - key: builder',
      `      ref: "template:${BUILDER_TEMPLATE}@^1"`,
      '      inherit: [name]',
      '  setup:',
      '    title: Set up {{name}}',
      '    instructions: The site {{name}} has been written from the kit. Check it and summarize it.',
      '    agent: builder',
      '',
    ]),
    file('schema.json', [SCHEMA]),
    file('templates/README.md.hbs', ['# {{name}}', '', '{{tagline}}', '']),
    file('templates/docs/index.md.hbs', [
      '# Welcome to {{name}}',
      '',
      'Written by Archeion before the agent ran.',
      '',
    ]),
  ];
}
