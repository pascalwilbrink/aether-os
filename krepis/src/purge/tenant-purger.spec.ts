import { purgeSteps, type ForeignKey } from './tenant-purger.js';

const fk = (
  child: string,
  parent: string,
  onDelete = 'a',
  childColumns = [`${parent.replace(/s$/, '')}_id`],
): ForeignKey => ({
  child,
  childColumns,
  parent,
  parentColumns: ['id'],
  onDelete,
});

describe('purgeSteps', () => {
  it('deletes tenant tables by their column, children first', () => {
    const steps = purgeSteps(
      new Map([
        ['agents', ['organization_id']],
        ['agent_versions', ['organization_id']],
      ]),
      [fk('agent_versions', 'agents')],
    );
    expect(steps).toEqual([
      { table: 'agent_versions', where: '"organization_id" = $1' },
      { table: 'agents', where: '"organization_id" = $1' },
    ]);
  });

  it('reaches tables without the column through keys that would refuse the delete', () => {
    const steps = purgeSteps(new Map([['tasks', ['organization_id']]]), [
      fk('executions', 'tasks'),
      fk('steps', 'executions'),
      fk('notes', 'tasks', 'c'),
    ]);
    expect(steps.map((s) => s.table)).toEqual(['steps', 'executions', 'tasks']);
    expect(steps[0].where).toBe(
      '("execution_id") IN (SELECT "id" FROM "executions" WHERE ("task_id") IN (SELECT "id" FROM "tasks" WHERE "organization_id" = $1))',
    );
  });

  it("takes every reference of a table, and any of a tenant table's columns", () => {
    const steps = purgeSteps(
      new Map([
        ['items', ['organization_id']],
        ['shares', ['organization_id', 'owner_organization_id']],
      ]),
      [
        fk('links', 'items', 'a', ['from_id']),
        fk('links', 'shares', 'r', ['share_id']),
      ],
    );
    expect(steps.find((s) => s.table === 'shares')?.where).toBe(
      '"organization_id" = $1 OR "owner_organization_id" = $1',
    );
    expect(steps.find((s) => s.table === 'links')?.where).toBe(
      '("from_id") IN (SELECT "id" FROM "items" WHERE "organization_id" = $1) OR ("share_id") IN (SELECT "id" FROM "shares" WHERE "organization_id" = $1 OR "owner_organization_id" = $1)',
    );
  });

  it('leaves self-references and cycles to one statement each', () => {
    const steps = purgeSteps(new Map([['work', ['organization_id']]]), [
      fk('work', 'work', 'a', ['parent_id']),
      fk('a', 'work'),
      fk('b', 'a', 'a', ['a_id']),
      fk('a', 'b', 'a', ['b_id']),
    ]);
    expect(steps.map((s) => s.table)).toEqual(['b', 'a', 'work']);
  });
});
