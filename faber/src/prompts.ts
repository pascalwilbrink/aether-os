import { input } from '@inquirer/prompts';

/**
 * The questions Faber asks a person (inquirer), behind an interface so tests
 * and non-interactive runs (CI) answer them without a terminal.
 */
export interface Prompts {
  /** Asks for a line of text; `defaultValue` when the person just presses enter. */
  text(message: string, defaultValue?: string): Promise<string>;
}

export const inquirerPrompts: Prompts = {
  text: (message, defaultValue) => input({ message, default: defaultValue }),
};

/** For CI and `--yes`: never asks, and fails if an answer is needed. */
export const noPrompts: Prompts = {
  text: (message, defaultValue) =>
    defaultValue === undefined
      ? Promise.reject(new Error(`An answer is needed: ${message}`))
      : Promise.resolve(defaultValue),
};
