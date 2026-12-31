import { z } from 'zod';
import { KeramosError } from '../errors.js';

/**
 * What Keramos keeps of a person's sign-in to one platform: who they are
 * (from the ID token, for `whoami` without a call) and a refresh token per
 * resource (the platform's, an organization's). Never an access token: those
 * live ten minutes, in memory, and a store entry stays small (Windows's
 * credential manager holds at most 2560 bytes).
 */
export const zStoredSignIn = z.object({
  issuer: z.string(),
  sub: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  /** Resource (`urn:aether-os`, `urn:aether-os:org:<id>`) → refresh token. */
  refreshTokens: z.record(z.string(), z.string()),
});

export type StoredSignIn = z.infer<typeof zStoredSignIn>;

/** Where sign-ins are kept: one entry per platform (its issuer). */
export interface TokenStore {
  /**
   * Fails with CredentialStoreUnavailableError where nothing can be kept,
   * before anyone signs in in a browser for nothing. (Reading can look fine
   * where writing is refused, as on a Linux without the Secret Service.)
   */
  check(): Promise<void>;
  read(issuer: string): Promise<StoredSignIn | undefined>;
  write(signIn: StoredSignIn): Promise<void>;
  delete(issuer: string): Promise<void>;
}

/** No credential store on this machine (a CI container, a minimal Linux). */
export class CredentialStoreUnavailableError extends KeramosError {
  constructor(cause: string) {
    super(
      `There is no credential store on this machine to keep a sign-in in (${cause}).`,
      1,
      "Keramos never writes tokens to a file. Use a service account's API key instead: set KERAMOS_API_KEY.",
    );
  }
}

const SERVICE = 'keramos';
/** The entry `check` writes and deletes again. */
const PROBE = 'keramos:check';

/**
 * The operating system's credential store (macOS Keychain, Windows
 * Credential Manager, the Secret Service on Linux), through @napi-rs/keyring.
 * Loaded when first used, so a platform without its binary is just "no
 * credential store".
 */
export class KeyringTokenStore implements TokenStore {
  private async entry(issuer: string) {
    try {
      const { AsyncEntry } = await import('@napi-rs/keyring');
      return new AsyncEntry(SERVICE, issuer);
    } catch (error) {
      throw new CredentialStoreUnavailableError(message(error));
    }
  }

  async check(): Promise<void> {
    const entry = await this.entry(PROBE);
    try {
      await entry.setPassword('ok');
      await entry.deletePassword();
    } catch (error) {
      throw new CredentialStoreUnavailableError(message(error));
    }
  }

  async read(issuer: string): Promise<StoredSignIn | undefined> {
    const entry = await this.entry(issuer);
    let value: string | null | undefined;
    try {
      value = await entry.getPassword();
    } catch (error) {
      throw new CredentialStoreUnavailableError(message(error));
    }
    if (!value) return undefined;
    const parsed = zStoredSignIn.safeParse(safeJson(value));
    // An entry Keramos can't read is treated as no sign-in, and replaced at the next.
    return parsed.success ? parsed.data : undefined;
  }

  async write(signIn: StoredSignIn): Promise<void> {
    const entry = await this.entry(signIn.issuer);
    try {
      await entry.setPassword(JSON.stringify(signIn));
    } catch (error) {
      throw new CredentialStoreUnavailableError(message(error));
    }
  }

  async delete(issuer: string): Promise<void> {
    const entry = await this.entry(issuer);
    try {
      await entry.deletePassword();
    } catch (error) {
      throw new CredentialStoreUnavailableError(message(error));
    }
  }
}

/** A store in memory, for tests. */
export class MemoryTokenStore implements TokenStore {
  readonly entries = new Map<string, StoredSignIn>();

  check(): Promise<void> {
    return Promise.resolve();
  }

  read(issuer: string): Promise<StoredSignIn | undefined> {
    return Promise.resolve(this.entries.get(issuer));
  }

  write(signIn: StoredSignIn): Promise<void> {
    this.entries.set(signIn.issuer, structuredClone(signIn));
    return Promise.resolve();
  }

  delete(issuer: string): Promise<void> {
    this.entries.delete(issuer);
    return Promise.resolve();
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}
