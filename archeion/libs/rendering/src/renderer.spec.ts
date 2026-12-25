import { RenderAborted, Renderer } from './renderer.js';

const job = (template: string, context: unknown = {}, extra = {}) => ({
  partials: {},
  refBase: '',
  root: context,
  items: [{ name: 'file.hbs', template, context }],
  ...extra,
});

describe('Renderer', () => {
  let renderer: Renderer;
  beforeEach(() => {
    renderer = new Renderer();
  });
  afterEach(() => renderer.close());

  it('renders with Archeion’s helpers, without escaping', async () => {
    const results = await renderer.render(
      job(
        '{{pascal name}} {{kebab name}} {{snake name}} {{camel name}} {{upper "a"}} <{{json list}}> {{join list "+"}} {{default missing "x"}} {{#if (and t (not f))}}yes{{/if}} {{#if (eq a 1)}}one{{/if}}\n{{indent 2 (yaml obj)}}',
        {
          name: 'user profile',
          list: [1, 2],
          t: true,
          f: false,
          a: 1,
          obj: { b: [1] },
          missing: null,
        },
      ),
    );
    expect(results).toEqual([
      {
        text: 'UserProfile user-profile user_profile userProfile A <[1,2]> 1+2 x yes one\n  b:\n    - 1',
      },
    ]);
  });

  it('gives each item its context, @root and @index, and the package’s partials', async () => {
    const results = await renderer.render({
      partials: { header: '// {{@root.app}}' },
      refBase: 'app.',
      root: { app: 'Shop', entities: [{ name: 'order' }, { name: 'invoice' }] },
      items: [
        {
          name: 'a',
          template: '{{> header}} {{name}} {{@index}}',
          context: { name: 'order' },
          index: 0,
        },
        {
          name: 'b',
          template: '{{> header}} {{name}} {{@index}}',
          context: { name: 'invoice' },
          index: 1,
        },
        { name: 'c', template: '{{ref "team" "id"}}', context: {} },
      ],
    });
    expect(results).toEqual([
      { text: '// Shop order 0' },
      { text: '// Shop invoice 1' },
      { text: '$ref:steps.app.team.id' },
    ]);
  });

  it('refuses missing parameters, unknown helpers, partials and decorators, each on its own', async () => {
    const results = await renderer.render({
      partials: { broken: '{{#if}}' },
      refBase: '',
      root: {},
      items: [
        { name: 'missing', template: 'Hi {{name}}', context: {} },
        { name: 'helper', template: '{{exec "rm"}}', context: {} },
        { name: 'partial', template: '{{> nope}}', context: {} },
        {
          name: 'dynamic',
          template: '{{> (lookup . "p")}}',
          context: { p: 'x' },
        },
        { name: 'decorator', template: '{{* custom}}', context: {} },
        { name: 'log', template: '{{log "x"}}', context: {} },
        { name: 'broken', template: '{{> broken}}', context: {} },
        { name: 'proto', template: '{{constructor.name}}', context: {} },
        { name: 'ok', template: 'fine', context: {} },
      ],
    });
    expect(results.map((r) => ('error' in r ? r.error : r.text))).toEqual([
      expect.stringContaining('"name" not defined'),
      expect.stringContaining('unknown helper exec'),
      expect.stringContaining('The partial nope could not be found'),
      'Partials are named, never computed (line 1).',
      'Only the inline decorator is allowed (line 1).',
      expect.stringContaining('unknown helper log'),
      expect.stringContaining("The partial broken doesn't compile"),
      expect.stringMatching(/.*/),
      'fine',
    ]);
    expect(results[7]).not.toEqual({ text: 'Object' });
  });

  it('stops a template that runs too long, and starts again afterwards', async () => {
    const slow = new Renderer({ templateMs: 300, heapMb: 64, maxOutput: 1e9 });
    const loop =
      '{{#each a}}{{#each @root.a}}{{#each @root.a}}{{#each @root.a}}x{{/each}}{{/each}}{{/each}}{{/each}}';
    const a = Array.from({ length: 200 }, (_, i) => i);
    await expect(slow.render(job(loop, { a }))).rejects.toThrow(RenderAborted);
    await expect(slow.render(job('ok'))).resolves.toEqual([{ text: 'ok' }]);
    await slow.close();
  });

  it('stops a template that needs too much memory', async () => {
    const big =
      '{{#each a}}{{#each @root.a}}{{#each @root.a}}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx{{/each}}{{/each}}{{/each}}';
    const a = Array.from({ length: 300 }, (_, i) => i);
    const small = new Renderer({
      templateMs: 20000,
      heapMb: 16,
      maxOutput: 1e12,
    });
    // Either the heap runs out (the worker is terminated) or V8 refuses the
    // string first: never an answer.
    const outcome = await small.render(job(big, { a })).then(
      (results) => results[0],
      (error: Error) => ({ error: error.message }),
    );
    expect(outcome).toEqual({
      error: expect.stringMatching(/MiB|string length/),
    });
    await small.close();
  });
});
