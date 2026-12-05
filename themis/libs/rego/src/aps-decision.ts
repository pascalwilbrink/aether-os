/**
 * Whether a value is an APS decision Hephaestus accepts (its `OpaDecisions`):
 * what a set's `data.policy.<point>.decision` must be, when it's defined.
 * The base policies' dispatcher denies anything else, so this check only
 * keeps a set that would always deny from being published. Aether's
 * extensions (`../../../../docs/policies.md`): `halt` on a `deny`, and
 * `redactions` on a `transform`. At `model` (Pylon's point), only `allow`,
 * `audit` and `deny`; at `approval` (Hephaestus's, before artifacts are
 * completed), only `allow`, `audit` and Aether's `require_approval`.
 */
export function apsDecisionProblem(
  value: unknown,
  point?: string,
): string | null {
  if (!isObject(value)) {
    return 'is not an object';
  }
  const decision = value;
  if (point === 'approval') {
    return ['allow', 'audit', 'require_approval'].includes(
      decision.decision as string,
    )
      ? reasonProblem(decision)
      : 'at `approval`, a decision must be allow, audit or require_approval';
  }
  if (
    point === 'model' &&
    (decision.decision === 'redact' || decision.decision === 'transform')
  ) {
    return 'at `model`, a decision must be allow, audit or deny';
  }
  switch (decision.decision) {
    case 'allow':
      return null;
    case 'audit':
      return reasonProblem(decision);
    case 'deny':
      return (
        reasonProblem(decision) ??
        (decision.halt === undefined || typeof decision.halt === 'boolean'
          ? null
          : '`halt` must be true or false')
      );
    case 'redact':
      return Array.isArray(decision.redactions) &&
        decision.redactions.length > 0
        ? redactionsProblem(decision.redactions)
        : 'a `redact` decision needs `redactions` (a non-empty array)';
    case 'transform': {
      const operations = isObject(decision.transformation)
        ? decision.transformation.operations
        : undefined;
      if (!Array.isArray(operations)) {
        return 'a `transform` decision needs `transformation.operations` (an array)';
      }
      const operation = operations.findIndex(
        (op) =>
          !isObject(op) ||
          !['set', 'prepend', 'append'].includes(op.op as string) ||
          !isField(op.field) ||
          !('value' in op),
      );
      if (operation !== -1) {
        return `operation ${operation} needs \`op\` (set, prepend or append), \`field\` and \`value\``;
      }
      if (decision.redactions === undefined) return null;
      return Array.isArray(decision.redactions)
        ? redactionsProblem(decision.redactions)
        : '`redactions` must be an array';
    }
    default:
      return '`decision` must be allow, deny, audit, redact or transform';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isField(value: unknown): boolean {
  return typeof value === 'string' && value !== '';
}

function reasonProblem(decision: Record<string, unknown>): string | null {
  return decision.reason === undefined || typeof decision.reason === 'string'
    ? null
    : '`reason` must be a string';
}

function redactionsProblem(redactions: unknown[]): string | null {
  const at = redactions.findIndex(
    (r) =>
      !isObject(r) ||
      !isField(r.field) ||
      !['mask', 'remove', 'replace'].includes(r.strategy as string) ||
      (r.strategy === 'replace' && typeof r.pattern !== 'string') ||
      (r.pattern !== undefined && typeof r.pattern !== 'string') ||
      (r.replacement !== undefined && typeof r.replacement !== 'string'),
  );
  return at === -1
    ? null
    : `redaction ${at} needs \`field\`, \`strategy\` (mask, remove or replace; replace with a \`pattern\`) and text \`pattern\` and \`replacement\``;
}
