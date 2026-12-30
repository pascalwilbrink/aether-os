import { KeramosError } from './errors.js';

export type OutputFormat = 'text' | 'json';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['text', 'json'];

/** Where a command writes: stdout for its result, stderr for the rest. */
export interface Io {
  stdout(text: string): void;
  stderr(text: string): void;
  /** Whether stdin is a terminal (prompts are allowed only then). */
  readonly interactive: boolean;
}

/**
 * A command's result: text for people, or exactly the data as one JSON
 * document. In JSON mode stdout holds the result alone; notes go to stderr.
 */
export class Output {
  constructor(
    private readonly io: Io,
    readonly format: OutputFormat,
  ) {}

  result(data: unknown, text: () => string): void {
    if (this.format === 'json') {
      this.io.stdout(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      const shown = text();
      if (shown) this.io.stdout(shown.endsWith('\n') ? shown : `${shown}\n`);
    }
  }

  /**
   * A line of progress as it happens (a task's activity): stdout for people,
   * stderr in JSON mode, where stdout holds the result alone.
   */
  line(text: string): void {
    if (this.format === 'json') this.io.stderr(`${text}\n`);
    else this.io.stdout(`${text}\n`);
  }

  /** A note for a person (a change made, a warning): stderr, so stdout stays the result. */
  note(text: string): void {
    this.io.stderr(`${text}\n`);
  }
}

/**
 * Writes a failed command's error: its message and what to do next, or in
 * JSON mode a problem document (RFC 9457) on stderr.
 */
export function writeError(
  io: Io,
  format: OutputFormat,
  error: KeramosError,
): void {
  if (format === 'json') {
    const problem = error.problem
      ? { ...error.problem, exitCode: error.exitCode }
      : {
          type: 'about:blank',
          title: error.message,
          ...(error.hint ? { detail: error.hint } : {}),
          exitCode: error.exitCode,
        };
    io.stderr(`${JSON.stringify(problem, null, 2)}\n`);
    return;
  }
  io.stderr(`keramos: ${error.message}\n`);
  if (error.hint) io.stderr(`${error.hint}\n`);
}

/** A plain table: a header row and left-aligned columns, two spaces apart. */
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, column) =>
        column === cells.length - 1 ? cell : cell.padEnd(widths[column] ?? 0),
      )
      .join('  ')
      .trimEnd();
  return [line(headers), ...rows.map(line)].join('\n');
}
