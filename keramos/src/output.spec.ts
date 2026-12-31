import { table } from './output.js';

describe('table', () => {
  it('aligns columns two spaces apart, without trailing spaces', () => {
    expect(
      table(
        ['NAME', 'VALUE'],
        [
          ['a', '1'],
          ['longer', ''],
        ],
      ),
    ).toBe('NAME    VALUE\na       1\nlonger');
  });
});
