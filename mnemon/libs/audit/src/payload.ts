/** A payload up to this size, as JSON in UTF-8, is kept whole. */
export const MAX_PAYLOAD_BYTES = 16 * 1024;
/** A larger one keeps its top-level strings up to this length. */
export const MAX_KEPT_STRING = 256;

/**
 * What an entry keeps of an event's payload (`../../../docs/audit.md`):
 * the whole payload, or, past `MAX_PAYLOAD_BYTES`, only its short top-level
 * fields (IDs, states, numbers), marked truncated.
 */
export function capPayload(payload: Record<string, unknown>): {
  payload: Record<string, unknown>;
  truncated: boolean;
} {
  if (Buffer.byteLength(JSON.stringify(payload), 'utf8') <= MAX_PAYLOAD_BYTES) {
    return { payload, truncated: false };
  }
  const kept = Object.fromEntries(
    Object.entries(payload).filter(
      ([, value]) =>
        value === null ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        (typeof value === 'string' && value.length <= MAX_KEPT_STRING),
    ),
  );
  return { payload: kept, truncated: true };
}
