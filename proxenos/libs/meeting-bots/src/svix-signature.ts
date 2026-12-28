import { createHmac, timingSafeEqual } from 'node:crypto';

/** How old a delivery may be (Svix's own tolerance). */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export interface SignedDelivery {
  id: string;
  timestamp: string;
  /** Space-separated `v1,<base64>` signatures. */
  signature: string;
  body: Buffer;
}

/** The HMAC key of a Svix secret (`whsec_<base64>`, or the raw secret). */
function keyOf(secret: string): Buffer {
  return secret.startsWith('whsec_')
    ? Buffer.from(secret.slice('whsec_'.length), 'base64')
    : Buffer.from(secret, 'utf8');
}

/** A delivery's `v1` signature with this secret, as Svix computes it. */
export function svixSignature(
  secret: string,
  id: string,
  timestamp: string,
  body: Buffer,
): string {
  const hmac = createHmac('sha256', keyOf(secret));
  hmac.update(`${id}.${timestamp}.`);
  hmac.update(body);
  return `v1,${hmac.digest('base64')}`;
}

/**
 * Whether Recall.ai (through Svix) signed this delivery with the secret:
 * any of its `v1` signatures matches, compared in constant time, and its
 * timestamp is within five minutes of `now`.
 */
export function isValidSvixSignature(
  secret: string,
  delivery: SignedDelivery,
  now = Date.now(),
): boolean {
  const seconds = Number(delivery.timestamp);
  if (
    !Number.isInteger(seconds) ||
    Math.abs(now / 1000 - seconds) > WEBHOOK_TOLERANCE_SECONDS
  ) {
    return false;
  }
  const expected = Buffer.from(
    svixSignature(secret, delivery.id, delivery.timestamp, delivery.body),
  );
  return delivery.signature.split(' ').some((candidate) => {
    const given = Buffer.from(candidate.trim());
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
