import { zDescriptor } from './descriptor.js';
import { looksSecret } from './derived.js';
import { pythonEnvironmentOf } from './environment.js';
import { deploymentOrder } from './order.js';

// A Python app (Echo, CLAUDE.md, open question 15): its variables from the
// JSON Schema it keeps, and its place in the deployment order.
describe('a Python app', () => {
  const environment = pythonEnvironmentOf({
    properties: {
      PORT: { type: 'integer', minimum: 1, maximum: 65535, default: 3017 },
      SYNAXIS_URL: { type: 'string', format: 'uri' },
      STT_MODEL: { type: 'string', minLength: 1, default: 'whisper-1' },
      PISTIS_CLIENT_SECRET: { type: 'string', minLength: 1 },
    },
    required: ['PISTIS_CLIENT_SECRET'],
  });

  it('reads its variables from its JSON Schema', () => {
    expect(environment.variables).toEqual([
      { name: 'PISTIS_CLIENT_SECRET', required: true, defaultValue: undefined },
      { name: 'PORT', required: false, defaultValue: 3017 },
      { name: 'STT_MODEL', required: false, defaultValue: 'whisper-1' },
      { name: 'SYNAXIS_URL', required: false, defaultValue: undefined },
    ]);
  });

  it('checks an environment against it', () => {
    expect(
      environment.validate({
        PISTIS_CLIENT_SECRET: 'x',
        PORT: '3017',
        SYNAXIS_URL: 'http://synaxis',
      }),
    ).toEqual([]);
    expect(
      environment.validate({
        PORT: '70000',
        SYNAXIS_URL: 'synaxis',
        STT_MODEL: '',
      }),
    ).toEqual([
      { variable: 'PISTIS_CLIENT_SECRET', message: 'is required' },
      { variable: 'PORT', message: 'must be at most 65535' },
      { variable: 'STT_MODEL', message: 'must be at least 1 characters' },
      { variable: 'SYNAXIS_URL', message: 'must be a URL' },
    ]);
    expect(
      environment.validate({ PISTIS_CLIENT_SECRET: 'x', PORT: '3.5' }),
    ).toEqual([{ variable: 'PORT', message: 'must be an integer' }]);
  });

  it('is asked for work at run time, so calls to it order nothing', () => {
    const base = {
      image: 'aether-os/x',
      replicas: { min: 1, max: 2 },
      resources: { cpu: '250m', memory: '512Mi' },
    };
    const descriptors = [
      zDescriptor.parse({
        ...base,
        service: 'synaxis',
        kind: 'nest-service',
        port: 3021,
        calls: ['echo', 'polis'],
      }),
      zDescriptor.parse({
        ...base,
        service: 'echo',
        kind: 'python-app',
        port: 3017,
        calls: ['synaxis'],
      }),
      zDescriptor.parse({
        ...base,
        service: 'polis',
        kind: 'nest-service',
        port: 3001,
      }),
    ];
    expect(deploymentOrder(descriptors)).toEqual(['polis', 'synaxis', 'echo']);
  });

  it('names LiveKit’s API key without calling it a secret', () => {
    expect(looksSecret('LIVEKIT_API_KEY')).toBe(false);
    expect(looksSecret('LIVEKIT_API_SECRET')).toBe(true);
    expect(looksSecret('STT_API_KEY')).toBe(true);
  });
});
