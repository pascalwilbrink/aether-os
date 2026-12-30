import type { Repository } from 'typeorm';

import type { DomainEvent } from '../event/domain-event.js';
import type { AccessChangeEntity } from './access-change.entity.js';
import { AccessChanges } from './access-changes.js';
import type { Principal } from './principal.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER_ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e';

/** The table, as the queries `AccessChanges` sends see it. */
function fakeRepository() {
  const rows = new Map<
    string,
    { organization_id: string; sub: string; changed_at: Date }
  >();
  const query = (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('INSERT')) {
      const [organizationId, sub, changedAt] = params as [string, string, Date];
      const name = `${organizationId}:${sub}`;
      const existing = rows.get(name);
      rows.set(name, {
        organization_id: organizationId,
        sub,
        changed_at:
          existing && existing.changed_at > changedAt
            ? existing.changed_at
            : changedAt,
      });
      return Promise.resolve([]);
    }
    if (sql.startsWith('DELETE')) {
      const [before] = params as [Date];
      for (const [name, row] of rows) {
        if (row.changed_at < before) rows.delete(name);
      }
      return Promise.resolve([]);
    }
    return Promise.resolve([...rows.values()]);
  };
  return {
    rows,
    repository: { query } as unknown as Repository<AccessChangeEntity>,
  };
}

function event(
  eventType: string,
  sub: string,
  occurredAt: Date | string,
  organizationId = ORG,
): DomainEvent {
  return {
    eventId: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a50',
    eventType,
    schemaVersion: 1,
    aggregateId: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51',
    aggregateVersion: 2,
    occurredAt: occurredAt as Date,
    organizationId,
    projectId: null,
    actor: null,
    payload: {
      membershipId: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51',
      principal: { sub, sub_type: 'user' },
      scope: { type: 'organization', organizationId },
    },
  };
}

function principal(overrides: Partial<Principal> = {}): Principal {
  return {
    sub: 'u-1',
    subType: 'user',
    organizationId: ORG,
    organizationRoles: ['member'],
    projectRoles: {},
    projectId: null,
    taskId: null,
    taskTreeId: null,
    agentId: null,
    agentVersionId: null,
    sessionId: null,
    agentIds: null,
    actor: null,
    scopes: [],
    ...overrides,
  };
}

const CHANGED = new Date('2026-12-05T10:00:00.500Z');
const seconds = (date: string) => Date.parse(date) / 1000;

describe('AccessChanges', () => {
  it('refuses tokens issued before the change, in that organization only', async () => {
    const { repository } = fakeRepository();
    const changes = new AccessChanges({ refreshIntervalMs: 0 }, repository);
    await changes.onMembershipRevoked(
      event('membership.revoked', 'u-1', CHANGED),
    );

    expect(
      changes.isStale(principal({ issuedAt: seconds('2026-12-05T09:59:59Z') })),
    ).toBe(true);
    // The change's own second, and later, pass (`iat` is in whole seconds).
    expect(
      changes.isStale(principal({ issuedAt: seconds('2026-12-05T10:00:00Z') })),
    ).toBe(false);
    expect(
      changes.isStale(principal({ issuedAt: seconds('2026-12-05T10:05:00Z') })),
    ).toBe(false);

    const early = seconds('2026-12-05T09:00:00Z');
    expect(
      changes.isStale(
        principal({ issuedAt: early, organizationId: OTHER_ORG }),
      ),
    ).toBe(false);
    expect(changes.isStale(principal({ issuedAt: early, sub: 'u-2' }))).toBe(
      false,
    );
    // Without an issue time (made in code), or a platform token: nothing to compare.
    expect(changes.isStale(principal())).toBe(false);
    expect(
      changes.isStale(
        principal({
          issuedAt: early,
          subType: 'service',
          organizationId: null,
        }),
      ),
    ).toBe(false);
  });

  it('keeps the latest change, whatever order the events come in', async () => {
    const { repository, rows } = fakeRepository();
    const changes = new AccessChanges({ refreshIntervalMs: 0 }, repository);
    await changes.onProjectMembershipRoleChanged(
      event('project-membership.role-changed', 'u-1', CHANGED.toISOString()),
    );
    await changes.onMembershipRoleChanged(
      event('membership.role-changed', 'u-1', new Date('2026-12-05T09:00:00Z')),
    );
    expect(rows.get(`${ORG}:u-1`)?.changed_at).toEqual(CHANGED);
    expect(
      changes.isStale(principal({ issuedAt: seconds('2026-12-05T09:30:00Z') })),
    ).toBe(true);
  });

  it('learns what other instances recorded, and forgets changes past the retention', async () => {
    const { repository } = fakeRepository();
    const recorder = new AccessChanges({ refreshIntervalMs: 0 }, repository);
    const reader = new AccessChanges(
      { refreshIntervalMs: 0, retentionMs: 60 * 60 * 1000 },
      repository,
    );
    await recorder.onProjectMembershipRevoked(
      event('project-membership.revoked', 'u-1', CHANGED),
    );
    const before = principal({ issuedAt: seconds('2026-12-05T09:59:00Z') });
    expect(reader.isStale(before)).toBe(false);

    await reader.refresh(new Date('2026-12-05T10:00:05Z'));
    expect(reader.isStale(before)).toBe(true);

    await reader.refresh(new Date('2026-12-05T11:00:01Z'));
    expect(reader.isStale(before)).toBe(false);
  });
});
