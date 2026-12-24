import { describe, expect, it } from 'vitest';

import { configFrom } from './config.ts';

describe('configFrom', () => {
  it('defaults to the local services of pnpm start:dev', () => {
    expect(configFrom({})).toMatchObject({
      pistis: 'http://localhost:3003',
      polis: 'http://localhost:3001',
      agora: 'http://localhost:3008',
      pylon: 'http://localhost:3011',
      hephaestus: 'http://localhost:3002',
      kairos: 'http://localhost:3005',
      ergon: 'http://localhost:3013',
      operatorClientId: 'operator',
      clientId: 'iris',
      modelProvider: '',
      providerKey: '',
      taskTimeoutMs: 300_000,
    });
  });

  it('takes URLs without their trailing slash, and the model to use', () => {
    expect(
      configFrom({
        POLIS_URL: 'https://polis.example.com/',
        E2E_MODEL_PROVIDER: 'openai',
        E2E_MODEL: 'gpt-x',
        E2E_PROVIDER_KEY: 'sk-test-key',
        E2E_TASK_TIMEOUT_MS: '1000',
      }),
    ).toMatchObject({
      polis: 'https://polis.example.com',
      modelProvider: 'openai',
      model: 'gpt-x',
      providerKey: 'sk-test-key',
      taskTimeoutMs: 1000,
    });
  });

  it('refuses a key without its provider, and a timeout that is not a whole number', () => {
    expect(() => configFrom({ E2E_PROVIDER_KEY: 'sk-test-key' })).toThrow(
      'E2E_PROVIDER_KEY needs E2E_MODEL_PROVIDER',
    );
    expect(() => configFrom({ E2E_TASK_TIMEOUT_MS: 'soon' })).toThrow(
      'E2E_TASK_TIMEOUT_MS',
    );
  });
});
