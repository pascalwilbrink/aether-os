/**
 * Unified diffs of what `faber generate` would write (`faber diff`), line
 * by line: a longest common subsequence, then hunks with three lines of
 * context, in `diff -u`'s format. The files are small (a few hundred
 * lines), so the quadratic table is fine.
 */

interface Op {
  kind: ' ' | '-' | '+';
  line: string;
}

/** A file's lines, without the empty string after its final newline. */
function linesOf(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The edit from `a` to `b`: kept, removed and added lines, in order. */
function operations(a: string[], b: string[]): Op[] {
  const width = b.length + 1;
  // lcs[i * width + j]: the longest common subsequence of a[i..] and b[j..].
  const lcs = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', line: a[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      ops.push({ kind: '-', line: a[i++] });
    } else {
      ops.push({ kind: '+', line: b[j++] });
    }
  }
  while (i < a.length) ops.push({ kind: '-', line: a[i++] });
  while (j < b.length) ops.push({ kind: '+', line: b[j++] });
  return ops;
}

/**
 * The unified diff turning `before` (null: no file yet) into `after`, with
 * `path` in its headers; nothing when they're equal.
 */
export function unifiedDiff(
  path: string,
  before: string | null,
  after: string,
  context = 3,
): string[] {
  if (before === after) return [];
  const ops = operations(
    before === null ? [] : linesOf(before),
    linesOf(after),
  );
  const lines = [
    before === null ? '--- /dev/null' : `--- a/${path}`,
    `+++ b/${path}`,
  ];
  const changes = ops.flatMap((op, index) => (op.kind === ' ' ? [] : [index]));
  if (!changes.length) {
    // Same lines: only the final newline differs.
    return [...lines, '\\ only the final newline differs'];
  }

  // Changes closer than twice the context share a hunk.
  const groups: [number, number][] = [];
  for (const index of changes) {
    const last = groups.at(-1);
    if (last && index - last[1] <= 2 * context) last[1] = index;
    else groups.push([index, index]);
  }
  for (const [first, last] of groups) {
    const start = Math.max(0, first - context);
    const end = Math.min(ops.length, last + context + 1);
    const count = (from: number, to: number, kind: '-' | '+') =>
      ops.slice(from, to).filter((op) => op.kind !== (kind === '-' ? '+' : '-'))
        .length;
    const oldBefore = count(0, start, '-');
    const newBefore = count(0, start, '+');
    const oldCount = count(start, end, '-');
    const newCount = count(start, end, '+');
    const range = (before: number, length: number) =>
      `${length ? before + 1 : before},${length}`;
    lines.push(
      `@@ -${range(oldBefore, oldCount)} +${range(newBefore, newCount)} @@`,
      ...ops.slice(start, end).map((op) => `${op.kind}${op.line}`),
    );
  }
  return lines;
}
