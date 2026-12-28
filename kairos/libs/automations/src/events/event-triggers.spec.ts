import type { DomainEvent, EventActor } from '@kairos/core';

import type { StoredEventTrigger } from '../automation.entity.js';
import { actionProblems, storedTrigger } from '../triggers.js';
import {
  definitionProblems,
  TRIGGER_FIELDS,
} from '../workflows/definitions.js';
import {
  CATALOGUE,
  CATALOGUE_FIELDS,
  catalogueEntry,
  catalogueFieldsOf,
  catalogueSubscriptions,
} from './catalogue.js';
import { eventTriggerProblems, matchesEvent } from './event-triggers.js';

const ORG = 'org-1';
const PROJECT = 'project-1';
const OWN_ACCOUNT = 'account-own';

const workItem = {
  id: 'work-1',
  parentId: null,
  departmentId: 'dept-1',
  teamId: null,
  type: 'feature',
  title: 'Add exports',
  status: 'in_review' as const,
  priority: 'high' as const,
  needsReview: true,
  dueAt: null,
  source: { kind: 'person' as const, reference: null },
};

function domainEvent<P>(
  eventType: string,
  payload: P,
  overrides: Partial<DomainEvent<P>> = {},
): DomainEvent<P> {
  return {
    eventId: 'event-1',
    eventType,
    schemaVersion: 1,
    aggregateId: 'aggregate-1',
    aggregateVersion: 1,
    occurredAt: new Date('2026-12-10T10:00:00Z'),
    organizationId: ORG,
    projectId: PROJECT,
    actor: { sub: 'user-1', sub_type: 'user' },
    payload,
    ...overrides,
  };
}

const statusChanged = (overrides: Partial<DomainEvent<unknown>> = {}) =>
  domainEvent(
    'work-item.status-changed',
    {
      workItem,
      from: 'in_progress',
      to: 'in_review',
      action: 'submit',
      reason: null,
    },
    overrides,
  );

const pushed = (fromAetherOs = false) =>
  domainEvent(
    'git.pushed',
    {
      webhookDeliveryId: 'delivery-1',
      deliveryId: 'gh-1',
      repositoryId: 'repo-1',
      repository: 'acme/app',
      projectIds: ['project-0', PROJECT],
      links: [
        { projectId: 'project-0', linkId: 'link-0' },
        { projectId: PROJECT, linkId: 'link-1' },
      ],
      branch: 'main',
      before: 'aaa',
      after: 'bbb',
      fromAetherOs,
    },
    { projectId: null, actor: null },
  );

function automation(trigger: Partial<StoredEventTrigger> = {}) {
  return {
    id: 'automation-1',
    projectId: PROJECT,
    serviceAccountId: OWN_ACCOUNT,
    trigger: storedTrigger({
      type: 'event',
      event: 'ergon.work-item.status-changed',
      ...trigger,
    }) as StoredEventTrigger,
  };
}

function fire(
  trigger: Partial<StoredEventTrigger>,
  event: DomainEvent<unknown>,
): { linkId: string | null } | null {
  const entry = catalogueEntry(
    trigger.event ?? 'ergon.work-item.status-changed',
  )!;
  return matchesEvent(
    automation(trigger),
    entry,
    event,
    catalogueFieldsOf(entry, event.payload),
  );
}

describe('the catalogue', () => {
  it('names each event once, as <service>.<event type>', () => {
    const names = CATALOGUE.map((entry) => entry.event);
    expect(new Set(names).size).toBe(names.length);
    for (const entry of CATALOGUE) {
      expect(entry.event).toBe(`${entry.service}.${entry.eventType}`);
      expect(Object.keys(entry.fields).length).toBeGreaterThan(0);
    }
  });

  it('subscribes to each event at its service', () => {
    const subscriptions = catalogueSubscriptions();
    expect(subscriptions.ergon).toEqual([
      'work-item.created',
      'work-item.status-changed',
      'work-execution.completed',
    ]);
    expect(subscriptions.seshat).toContain('knowledge-item.accepted');
    expect(subscriptions.kriterion).toEqual([
      'evaluation.completed',
      'skill-opportunity.detected',
      'skill-version.struggling',
    ]);
    expect(subscriptions.agora).toContain('skill-candidate.evaluated');
  });

  it('reads fields as text and leaves out missing ones', () => {
    const entry = catalogueEntry('ergon.work-item.status-changed')!;
    const fields = catalogueFieldsOf(entry, statusChanged().payload);
    expect(fields).toMatchObject({
      'workItem.id': 'work-1',
      'workItem.status': 'in_review',
      'workItem.departmentId': 'dept-1',
      'workItem.sourceKind': 'person',
      from: 'in_progress',
      to: 'in_review',
      action: 'submit',
    });
    expect(fields).not.toHaveProperty('workItem.parentId');
    expect(fields).not.toHaveProperty('workItem.teamId');

    const evaluation = catalogueEntry('kriterion.evaluation.completed')!;
    expect(
      catalogueFieldsOf(evaluation, {
        evaluationId: 'evaluation-1',
        suiteId: 'suite-1',
        suiteVersionId: 'suite-version-1',
        agentId: 'agent-1',
        agentVersionId: 'version-1',
        summary: {
          results: 4,
          succeeded: 3,
          failed: 1,
          cancelled: 0,
          rejected: 0,
          awaitingReview: 0,
          passRate: 0.75,
          firstRoundPassRate: null,
          meanRounds: null,
          meanJudgeScore: null,
        },
      }),
    ).toMatchObject({ 'summary.passRate': '0.75', 'summary.failed': '1' });
  });

  it("lets workflows name every catalogue event's fields", () => {
    for (const field of CATALOGUE_FIELDS) {
      expect(TRIGGER_FIELDS).toContain(field);
    }
    expect(
      definitionProblems({
        start: 'check',
        steps: {
          check: {
            type: 'branch',
            cases: [
              {
                when: { field: 'trigger.summary.passRate', equals: '1' },
                next: 'done',
              },
            ],
            otherwise: 'done',
          },
          done: { type: 'end', outcome: 'succeeded' },
        },
      }),
    ).toEqual([]);
  });
});

describe('event triggers', () => {
  it('fills in their defaults', () => {
    expect(
      storedTrigger({ type: 'event', event: 'proxenos.git.pushed' }),
    ).toEqual({
      type: 'event',
      event: 'proxenos.git.pushed',
      when: null,
      includeServiceAccounts: false,
      repositoryLinkId: null,
    });
  });

  it('refuse events the catalogue does not list', () => {
    expect(
      eventTriggerProblems({ event: 'polis.organization.created' }),
    ).toEqual([
      {
        pointer: '/trigger/event',
        detail: expect.stringContaining('GET /v1/automation-events'),
      },
    ]);
  });

  it("check `when` against the event's fields", () => {
    expect(
      eventTriggerProblems({
        event: 'ergon.work-item.status-changed',
        when: {
          all: [
            { field: 'to', equals: 'in_review' },
            { field: 'task.id', exists: true },
            { field: 'from' },
          ],
        },
      }),
    ).toEqual([
      {
        pointer: '/trigger/when/all/1/field',
        detail: expect.stringContaining('Unknown field task.id'),
      },
      {
        pointer: '/trigger/when/all/2',
        detail: 'A field takes exactly one of equals, in and exists.',
      },
    ]);
  });

  it("let the action's texts use only the event's fields", () => {
    const trigger = { type: 'event' as const, event: 'proxenos.git.pushed' };
    expect(
      actionProblems(trigger, {
        task: {
          agentId: 'agent-1',
          title: 'Review {{after}} on {{repository}}',
          instructions: 'Check {{branch}} for {{workItem.id}}.',
        },
      }),
    ).toEqual([
      {
        pointer: '/action/task/instructions',
        detail: expect.stringContaining('Unknown fields {{workItem.id}}'),
      },
    ]);
  });
});

describe('matchesEvent', () => {
  it("fires for the automation's project when `when` holds", () => {
    expect(fire({}, statusChanged())).toEqual({ linkId: null });
    expect(
      fire(
        { when: { field: 'to', in: ['in_review', 'done'] } },
        statusChanged(),
      ),
    ).toEqual({ linkId: null });
    expect(
      fire({ when: { field: 'to', equals: 'done' } }, statusChanged()),
    ).toBeNull();
    // A missing field doesn't exist.
    expect(
      fire(
        { when: { field: 'workItem.parentId', exists: true } },
        statusChanged(),
      ),
    ).toBeNull();
  });

  it("doesn't fire for another project's event, or one without a project", () => {
    expect(fire({}, statusChanged({ projectId: 'project-2' }))).toBeNull();
    expect(fire({}, statusChanged({ projectId: null }))).toBeNull();
  });

  it('never fires on what Kairos caused', () => {
    const kairos: EventActor = { sub: 'kairos', sub_type: 'service' };
    const asAutomation: EventActor = {
      sub: 'account-other',
      sub_type: 'service_account',
      act: { sub: 'kairos' },
    };
    expect(
      fire({ includeServiceAccounts: true }, statusChanged({ actor: kairos })),
    ).toBeNull();
    expect(
      fire(
        { includeServiceAccounts: true },
        statusChanged({ actor: asAutomation }),
      ),
    ).toBeNull();
  });

  it("fires on a service account's events only when asked, never its own", () => {
    const other: EventActor = {
      sub: 'account-other',
      sub_type: 'service_account',
      act: { sub: 'hephaestus' },
    };
    const own: EventActor = { ...other, sub: OWN_ACCOUNT };
    expect(fire({}, statusChanged({ actor: other }))).toBeNull();
    expect(
      fire({ includeServiceAccounts: true }, statusChanged({ actor: other })),
    ).toEqual({ linkId: null });
    expect(
      fire({ includeServiceAccounts: true }, statusChanged({ actor: own })),
    ).toBeNull();
  });

  it("fires on a push for each linked project, with that project's link", () => {
    expect(fire({ event: 'proxenos.git.pushed' }, pushed())).toEqual({
      linkId: 'link-1',
    });
    expect(
      fire(
        { event: 'proxenos.git.pushed', repositoryLinkId: 'link-9' },
        pushed(),
      ),
    ).toBeNull();
    // Aether-os's own bot pushed: like a service account.
    expect(fire({ event: 'proxenos.git.pushed' }, pushed(true))).toBeNull();
    expect(
      fire(
        { event: 'proxenos.git.pushed', includeServiceAccounts: true },
        pushed(true),
      ),
    ).toEqual({ linkId: 'link-1' });
  });

  it("takes knowledge's project from the item, not the envelope", () => {
    const item = (projectId: string | null) =>
      domainEvent(
        'knowledge-item.proposed',
        {
          itemId: 'item-1',
          projectId,
          departmentId: projectId ? null : 'dept-1',
          type: 'lesson',
          status: 'proposed',
          version: 1,
          sourceKind: 'task',
          supersededBy: null,
        },
        { projectId: null },
      );
    const trigger = { event: 'seshat.knowledge-item.proposed' };
    expect(fire(trigger, item(PROJECT))).toEqual({ linkId: null });
    expect(fire(trigger, item(null))).toBeNull();
  });

  it("doesn't fire for another event", () => {
    const entry = catalogueEntry('ergon.work-item.created')!;
    expect(matchesEvent(automation(), entry, statusChanged(), {})).toBeNull();
  });
});
