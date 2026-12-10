/**
 * US dollar amounts as decimal strings (`../docs/api.md`: at most 6
 * decimals), added and compared exactly, in millionths of a dollar.
 */
const SCALE = 6;
const USD = /^(\d+)(?:\.(\d+))?$/;

/** Millionths of a dollar; decimals past the sixth are cut. */
export function micros(usd: string): bigint {
  const match = USD.exec(usd.trim());
  if (!match) {
    throw new Error(`Not a dollar amount: ${usd}`);
  }
  const fraction = (match[2] ?? '').slice(0, SCALE).padEnd(SCALE, '0');
  return BigInt(match[1]) * 10n ** BigInt(SCALE) + BigInt(fraction);
}

/** The shortest decimal string: `12.5`, `0.000123`, `3`. */
export function usd(micro: bigint): string {
  const whole = micro / 10n ** BigInt(SCALE);
  const fraction = (micro % 10n ** BigInt(SCALE))
    .toString()
    .padStart(SCALE, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** A stored amount (Postgres's `numeric` gives trailing zeros) as an API one. */
export function usdOrNull(value: string | null): string | null {
  return value === null ? null : usd(micros(value));
}

/** The sum, or null when any amount is unknown (a model without a price). */
export function sumUsd(amounts: readonly (string | null)[]): string | null {
  let total = 0n;
  for (const amount of amounts) {
    if (amount === null) return null;
    total += micros(amount);
  }
  return usd(total);
}

/** Whether `cost` has reached `limit`. */
export function reached(cost: string, limit: string): boolean {
  return micros(cost) >= micros(limit);
}
