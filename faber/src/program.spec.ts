import type { Command } from 'commander';

import { createProgram, NotImplementedError } from './program.js';
import { noPrompts, type Prompts } from './prompts.js';

const program = (prompts: Prompts = noPrompts): Command => {
  const output: string[] = [];
  return createProgram(prompts)
    .exitOverride()
    .configureOutput({
      writeOut: (text) => output.push(text),
      writeErr: (text) => output.push(text),
    });
};

const parse = (args: string[], prompts?: Prompts) =>
  program(prompts).parseAsync(args, { from: 'user' });

describe('faber', () => {
  it('declares every command of the design', () => {
    expect(program().commands.map((command) => command.name())).toEqual([
      'init',
      'generate',
      'image',
      'check',
      'diff',
      'list',
    ]);
  });

  it('refuses an unknown command', async () => {
    await expect(parse(['deploy'])).rejects.toMatchObject({
      code: 'commander.unknownCommand',
    });
  });

  it('says a command is not implemented yet', async () => {
    await expect(parse(['generate', '--all'])).rejects.toBeInstanceOf(
      NotImplementedError,
    );
  });

  it('asks for the service when init is given none', async () => {
    const text = vi.fn().mockResolvedValue('no-such-service');
    await expect(parse(['init'], { text })).rejects.toThrow(
      'No service no-such-service',
    );
    expect(text).toHaveBeenCalledWith('Which service?');
  });

  it("doesn't ask in CI", async () => {
    await expect(parse(['init'])).rejects.toThrow('An answer is needed');
  });
});
