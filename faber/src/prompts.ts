import { input, select } from '@inquirer/prompts';

/**
 * The questions Faber asks a person (inquirer), behind an interface so tests
 * and non-interactive runs (CI) answer them without a terminal.
 */
export interface Prompts {
  /** Asks for a line of text; `defaultValue` when the person just presses enter. */
  text(message: string, defaultValue?: string): Promise<string>;
  /** Asks to pick one of `choices` (values, each with what it means). */
  select<T extends string>(
    message: string,
    choices: { value: T; description: string }[],
  ): Promise<T>;
}

export const inquirerPrompts: Prompts = {
  text: (message, defaultValue) => input({ message, default: defaultValue }),
  select: (message, choices) =>
    select({
      message,
      choices: choices.map(({ value, description }) => ({
        value,
        name: `${value}: ${description}`,
      })),
    }),
};

/** For CI and `--yes`: never asks, and fails if an answer is needed. */
export const noPrompts: Prompts = {
  text: (message, defaultValue) =>
    defaultValue === undefined
      ? Promise.reject(new Error(`An answer is needed: ${message}`))
      : Promise.resolve(defaultValue),
  select: (message) =>
    Promise.reject(new Error(`An answer is needed: ${message}`)),
};
