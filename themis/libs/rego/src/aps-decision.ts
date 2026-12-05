/**
 * Whether a value is an APS decision Hephaestus accepts (its `OpaDecisions`):
 * what a set's `data.policy.<point>.decision` must be, when it's defined.
 * The base policies' dispatcher denies anything else, so this check only
 * keeps a set that would always deny from being published.
 */
export function apsDecisionProblem(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'is not an object';
  }
  const decision = value as Record<string, unknown>;
  switch (decision.decision) {
    case 'allow':
      return null;
    case 'deny':
    case 'audit':
      return decision.reason === undefined ||
        typeof decision.reason === 'string'
        ? null
        : '`reason` must be a string';
    case 'redact':
      return Array.isArray(decision.redactions)
        ? null
        : 'a `redact` decision needs `redactions` (an array)';
    case 'transform':
      return 'transformation' in decision
        ? null
        : 'a `transform` decision needs `transformation`';
    default:
      return '`decision` must be allow, deny, audit, redact or transform';
  }
}
