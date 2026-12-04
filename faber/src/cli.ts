#!/usr/bin/env node
import { createProgram, NotImplementedError } from './program.js';
import { inquirerPrompts, noPrompts } from './prompts.js';

// Asks questions only in a terminal; in CI every answer must be given.
const prompts = process.stdin.isTTY ? inquirerPrompts : noPrompts;

try {
  await createProgram(prompts).parseAsync(process.argv);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = error instanceof NotImplementedError ? 2 : 1;
}
