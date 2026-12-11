// node --test scripts/env (pnpm env:test)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  HEADER,
  parseDotenv,
  renderPackageEnv,
  resolvePackage,
  unusedProblems,
  valueProblem,
} from './env-files.mjs';
import { merge } from './schemas.mjs';

const polis = {
  dir: 'polis',
  prefix: 'POLIS',
  schemaPath: 'polis/libs/core/src/config/env.schema.json',
};
const iris = {
  dir: 'ui/iris',
  prefix: 'IRIS',
  schemaPath: 'ui/iris/config/env.schema.json',
};
const polisSchema = {
  properties: {
    PORT: { type: 'integer', exclusiveMinimum: 0, default: 3001 },
    DATABASE_URL: { type: 'string', format: 'uri' },
    LOG_LEVEL: { type: 'string', enum: ['info', 'debug'] },
    RATE_LIMITS: { type: 'string', default: '' },
  },
  required: ['DATABASE_URL'],
};
const rootOf = (text) => parseDotenv(text).variables;

describe('parseDotenv', () => {
  it('reads NAME=value lines, unquoting values and keeping them as written', () => {
    const { variables, problems } = parseDotenv(
      [
        '# a comment',
        '',
        'A=1',
        'export B="two words"',
        "C='#not a comment'",
        'D=',
        'E=x=y',
      ].join('\n'),
    );
    assert.deepEqual(problems, []);
    assert.deepEqual(Object.fromEntries(variables), {
      A: { raw: '1', value: '1' },
      B: { raw: '"two words"', value: 'two words' },
      C: { raw: "'#not a comment'", value: '#not a comment' },
      D: { raw: '', value: '' },
      E: { raw: 'x=y', value: 'x=y' },
    });
  });

  it('reports lines it can’t read and names set twice', () => {
    const { problems } = parseDotenv('A=1\nnot a variable\nA=2');
    assert.deepEqual(problems, [
      'line 2: not NAME=value',
      'line 3: A is set twice',
    ]);
  });
});

describe('resolvePackage', () => {
  it('takes PREFIX__NAME over NAME, and leaves out what the root doesn’t set', () => {
    const root = rootOf(
      'PORT=9999\nPOLIS__PORT=3001\nDATABASE_URL=postgres://x/shared\nUNRELATED=1',
    );
    const { values, problems } = resolvePackage(polis, polisSchema, root);
    assert.deepEqual(problems, []);
    assert.deepEqual(values, [
      { name: 'PORT', raw: '3001', from: 'POLIS__PORT' },
      { name: 'DATABASE_URL', raw: 'postgres://x/shared', from: 'DATABASE_URL' },
    ]);
  });

  it('reports a required variable missing, bad values and unknown scoped ones', () => {
    const root = rootOf(
      'POLIS__PORT=0\nLOG_LEVEL=loud\nPOLIS__DATABSE_URL=postgres://typo',
    );
    const { problems } = resolvePackage(polis, polisSchema, root);
    assert.deepEqual(problems, [
      'POLIS__PORT=0: must be more than 0',
      'DATABASE_URL is required: set DATABASE_URL or POLIS__DATABASE_URL in the root .env',
      'LOG_LEVEL=loud: must be one of info, debug',
      'POLIS__DATABSE_URL: polis has no variable DATABSE_URL',
    ]);
  });

  it('keeps an empty value the schema allows', () => {
    const root = rootOf('DATABASE_URL=postgres://x/y\nRATE_LIMITS=');
    const { values, problems } = resolvePackage(polis, polisSchema, root);
    assert.deepEqual(problems, []);
    assert.equal(values.at(-1).name, 'RATE_LIMITS');
  });
});

describe('unusedProblems', () => {
  it('reports shared variables no package reads and prefixes of no package', () => {
    const root = rootOf('PORT=1\nNOBODY=1\nIRIS__IRIS_URL=http://x\nIRSI__X=1');
    assert.deepEqual(
      unusedProblems(
        [polis, iris],
        [polisSchema, { properties: { IRIS_URL: {} } }],
        root,
      ),
      [
        'NOBODY: no package reads it',
        'IRSI__X: no package has the prefix IRSI (POLIS, IRIS)',
      ],
    );
  });
});

describe('valueProblem', () => {
  it('checks values as the services read them', () => {
    const integer = { type: 'integer', minimum: 1, maximum: 10 };
    assert.equal(valueProblem(integer, '5'), null);
    assert.equal(valueProblem(integer, '5.5'), 'must be integer');
    assert.equal(valueProblem(integer, '11'), 'must be at most 10');
    assert.equal(valueProblem({ type: 'number' }, '0.3'), null);
    assert.equal(valueProblem({ type: 'boolean' }, 'yes'), 'must be boolean');
    assert.equal(
      valueProblem({ type: 'string', format: 'uri' }, 'not a url'),
      'must be a URL',
    );
    assert.equal(
      valueProblem({ type: 'string', minLength: 32 }, 'short'),
      'must be at least 32 characters',
    );
    assert.equal(
      valueProblem({ type: 'string', pattern: '^[a-z]+$' }, 'ABC'),
      'must match ^[a-z]+$',
    );
    assert.equal(
      valueProblem({ anyOf: [{ type: 'integer' }, { const: 'off' }] }, 'off'),
      null,
    );
  });
});

describe('renderPackageEnv', () => {
  it('starts with the header env:sync recognises its own files by', () => {
    const text = renderPackageEnv(iris, [
      { name: 'IRIS_URL', raw: 'http://localhost:3010' },
    ]);
    assert.ok(text.startsWith(HEADER));
    assert.match(text, /\(\.\.\/\.\.\/\.env\)/);
    assert.match(text, /Variables: config\/env\.schema\.json\./);
    assert.ok(text.endsWith('IRIS_URL=http://localhost:3010\n'));
  });
});

describe('merge (schemas)', () => {
  it('adds Krepis’s runtime variables zEnv doesn’t declare, zEnv’s winning', () => {
    const merged = merge(
      {
        properties: { PORT: { type: 'integer' }, OPENBAO_ADDR: { type: 'string' } },
        required: ['PORT'],
      },
      {
        properties: {
          OPENBAO_ADDR: { type: 'string', format: 'uri' },
          LOG_LEVEL: { type: 'string' },
        },
      },
    );
    assert.deepEqual(Object.keys(merged.properties), [
      'PORT',
      'OPENBAO_ADDR',
      'LOG_LEVEL',
    ]);
    assert.deepEqual(merged.properties.OPENBAO_ADDR, { type: 'string' });
    assert.deepEqual(merged.required, ['PORT']);
  });
});
