import { describe, expect, it } from 'vitest';

import { builderTemplate, KIT_FILES, kitPackage } from './kit.ts';

describe('the flow’s kit', () => {
  it('puts the flow’s model in the builder agent’s version', () => {
    const agent = builderTemplate({ provider: 'ollama', model: 'llama3' }).find(
      (file) => file.path === 'agent.yaml.hbs',
    );
    expect(agent?.content).toContain('provider: "ollama", model: "llama3"');
    expect(agent?.content).toContain('sandboxRequired: true');
  });

  it('writes the files the flow looks for', () => {
    const templates = kitPackage()
      .map((file) => file.path)
      .filter((path) => path.startsWith('templates/'))
      .map((path) => path.slice('templates/'.length).replace(/\.hbs$/, ''));
    expect(templates.sort()).toEqual([...KIT_FILES].sort());
  });
});
