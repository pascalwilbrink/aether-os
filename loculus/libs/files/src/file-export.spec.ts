import { describe, expect, it } from 'vitest';

import { exportPath } from './file-export.js';

describe('exportPath', () => {
  it("puts a project's file under its project, and the organization's own under organization", () => {
    expect(exportPath({ id: 'f', projectId: 'p', fileName: 'a.md' })).toBe(
      'files/p/f/a.md',
    );
    expect(exportPath({ id: 'f', projectId: null, fileName: 'a.md' })).toBe(
      'files/organization/f/a.md',
    );
  });

  it('keeps a name from leaving its folder', () => {
    expect(
      exportPath({ id: 'f', projectId: null, fileName: '../x\\y/z\n' }),
    ).toBe('files/organization/f/__x_y_z_');
    expect(exportPath({ id: 'f', projectId: null, fileName: '' })).toBe(
      'files/organization/f/file',
    );
  });
});
