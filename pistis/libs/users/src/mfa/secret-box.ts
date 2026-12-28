import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

/** What a factor's secret is stored as: AES-256-GCM, naming its key. */
export interface SealedSecret {
  /** base64url of IV (12 bytes), tag (16 bytes) and ciphertext. */
  ciphertext: string;
  /** The key that sealed it (`keyId`). */
  keyId: string;
}

/**
 * Outside production without `MFA_ENCRYPTION_KEYS`: a fixed key, so
 * factors added locally survive a restart. Never used in production.
 */
export const DEVELOPMENT_MFA_KEY = createHash('sha256')
  .update('aether-os development mfa key')
  .digest();

/** A key's ID: the start of its SHA-256 (the key itself is never stored). */
export function keyId(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

/**
 * Seals and opens second factors' secrets (`../../../../docs/mfa.md`,
 * Factors): unlike a password, Pistis needs an authenticator app's secret
 * itself to check a code, so a copy of the database alone must not give it.
 * The first key seals; any opens what it sealed, so keys rotate by adding
 * one in front and dropping the old one once nothing names it.
 */
export class SecretBox {
  private readonly keys: Map<string, Buffer>;
  private readonly sealing: { id: string; key: Buffer };

  constructor(keys: readonly Buffer[]) {
    if (keys.length === 0) throw new Error('SecretBox needs a key');
    for (const key of keys) {
      if (key.length !== 32) throw new Error('MFA keys are 32 bytes');
    }
    this.keys = new Map(keys.map((key) => [keyId(key), key]));
    this.sealing = { id: keyId(keys[0]), key: keys[0] };
  }

  seal(secret: Buffer, context: string): SealedSecret {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.sealing.key, iv);
    // Bound to what it belongs to: a secret copied to another row won't open.
    cipher.setAAD(Buffer.from(context));
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return {
      ciphertext: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
        'base64url',
      ),
      keyId: this.sealing.id,
    };
  }

  /** The secret; throws when its key is gone or it was tampered with. */
  open(sealed: SealedSecret, context: string): Buffer {
    const key = this.keys.get(sealed.keyId);
    if (!key) {
      throw new Error(`MFA key ${sealed.keyId} isn't configured`);
    }
    const bytes = Buffer.from(sealed.ciphertext, 'base64url');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]);
  }
}
