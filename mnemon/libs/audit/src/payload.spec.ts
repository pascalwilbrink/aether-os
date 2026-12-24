import { capPayload, MAX_PAYLOAD_BYTES } from './payload.js';

describe('capPayload', () => {
  it('keeps a small payload whole', () => {
    const payload = { taskId: 'a', nested: { list: [1, 2] } };
    expect(capPayload(payload)).toEqual({ payload, truncated: false });
  });

  it('keeps only the short top-level fields of a large one', () => {
    const payload = {
      skillId: 'b',
      version: 3,
      published: true,
      description: null,
      files: [{ path: 'SKILL.md', content: 'x'.repeat(MAX_PAYLOAD_BYTES) }],
      long: 'y'.repeat(300),
    };
    expect(capPayload(payload)).toEqual({
      payload: { skillId: 'b', version: 3, published: true, description: null },
      truncated: true,
    });
  });

  it('counts bytes, not characters', () => {
    const payload = { text: 'é'.repeat(MAX_PAYLOAD_BYTES / 2) };
    expect(capPayload(payload).truncated).toBe(true);
  });
});
