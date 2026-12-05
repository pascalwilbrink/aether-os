import type { PolicyProblem } from './rego-toolchain.js';

/** An AST term as `opa parse --format json` writes it. */
interface Term {
  type?: unknown;
  value?: unknown;
  location?: { row?: number };
}

/**
 * Themis's own rules for a module, on its AST (`opa parse --format json`):
 *
 * - its package is `policy` or under it, and not `policy.params` (the
 *   version's params live there), so moving the set into its namespace in
 *   the bundle (`opa refactor move`) moves all of it;
 * - it reads no data but its own set's (`data.policy…`): never another
 *   set's, nor the bundle's index of who applies what, nor all of `data`.
 */
export function moduleProblems(path: string, ast: unknown): PolicyProblem[] {
  const problems: PolicyProblem[] = [];
  const module = ast as { package?: { path?: Term[] } };
  const packagePath = module.package?.path ?? [];
  const parts = packagePath.slice(1).map((term) => term.value);
  if (parts[0] !== 'policy') {
    problems.push(
      problem(
        path,
        null,
        `The package must be \`policy\` or under it (e.g. \`package policy.tool_call\`), not \`${packageName(parts)}\`.`,
      ),
    );
  } else if (parts[1] === 'params') {
    problems.push(
      problem(
        path,
        null,
        "`policy.params` holds the version's params: use another package.",
      ),
    );
  }

  const { package: _package, ...rest } = module as Record<string, unknown>;
  const visit = (term: Term): boolean => {
    if (isDataVar(term)) {
      problems.push(
        problem(
          path,
          term.location?.row ?? null,
          'A policy set reads only `data.policy` (its own rules and params), never `data` itself.',
        ),
      );
      return false;
    }
    if (term.type === 'ref' && Array.isArray(term.value)) {
      const [head, next, ...tail] = term.value as Term[];
      if (isDataVar(head)) {
        if (!(next?.type === 'string' && next.value === 'policy')) {
          problems.push(
            problem(
              path,
              head.location?.row ?? null,
              'A policy set reads only `data.policy` (its own rules and params).',
            ),
          );
        }
        // The rest of the reference (e.g. `data.policy[x]`'s `x`).
        walk(tail, visit);
        return false;
      }
    }
    return true;
  };
  walk(rest, visit);

  return problems;
}

function packageName(parts: unknown[]): string {
  return ['data', ...parts].join('.').replace(/^data\./, '') || 'data';
}

function isDataVar(term: unknown): boolean {
  return (
    typeof term === 'object' &&
    term !== null &&
    (term as Term).type === 'var' &&
    (term as Term).value === 'data'
  );
}

function problem(
  path: string,
  row: number | null,
  message: string,
): PolicyProblem {
  return { stage: 'rules', message, path, row };
}

/** Visits every object in the AST; `visit` returns false to skip what's under it. */
function walk(node: unknown, visit: (term: Term) => boolean): void {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (typeof node !== 'object' || node === null) {
    return;
  }
  if (!visit(node as Term)) {
    return;
  }
  for (const value of Object.values(node)) {
    walk(value, visit);
  }
}
