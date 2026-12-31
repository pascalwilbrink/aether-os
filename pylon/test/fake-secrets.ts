import { SecretStore, SecretStoreUnavailableError } from '@pylon/core';

/** OpenBao in memory, by path; `down` makes every call fail. */
export class FakeSecretStore extends SecretStore {
  readonly secrets = new Map<string, Record<string, unknown>>();
  down = false;

  read(path: string): Promise<Record<string, unknown> | null> {
    if (this.down) return Promise.reject(this.unavailable());
    return Promise.resolve(this.secrets.get(path) ?? null);
  }

  write(path: string, data: Record<string, unknown>): Promise<void> {
    if (this.down) return Promise.reject(this.unavailable());
    this.secrets.set(path, data);
    return Promise.resolve();
  }

  delete(path: string): Promise<void> {
    if (this.down) return Promise.reject(this.unavailable());
    this.secrets.delete(path);
    return Promise.resolve();
  }
  list(folder: string): Promise<string[]> {
    const prefix = folder.endsWith('/') ? folder : `${folder}/`;
    const names = new Set<string>();
    for (const path of this.secrets.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash + 1));
    }
    return Promise.resolve([...names]);
  }

  private unavailable() {
    return new SecretStoreUnavailableError('OpenBao is down', 'unreachable');
  }
}
