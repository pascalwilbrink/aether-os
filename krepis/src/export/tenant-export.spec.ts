import { SECRET_COLUMN } from './tenant-export.js';

describe('SECRET_COLUMN', () => {
  it.each([
    'key_hash',
    'token_hash',
    'client_secret',
    'webhook_secret',
    'password',
    'password_hash',
    'credential_ref',
    'credentials',
    'refresh_token',
    'token',
    'private_key',
  ])('leaves out %s', (column) => {
    expect(SECRET_COLUMN.test(column)).toBe(true);
  });

  it.each(['id', 'name', 'hashed_at_version', 'input_tokens', 'tokens_used'])(
    'keeps %s',
    (column) => {
      expect(SECRET_COLUMN.test(column)).toBe(false);
    },
  );
});
