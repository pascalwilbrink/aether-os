import type { DomainEvent } from '@kairos/core';

import type { StoredEventTrigger } from '../automation.entity.js';
import { KAIROS_SERVICE } from '../triggers.js';
import { conditionProblems, holds } from '../workflows/definitions.js';
import {
  catalogueEntry,
  fieldNamesOf,
  type CatalogueEntry,
} from './catalogue.js';

/**
 * Problems with an event trigger, as JSON Pointers under `/trigger`: an
 * event the catalogue doesn't list, and a `when` condition that is
 * malformed or names a field the event doesn't have.
 */
export function eventTriggerProblems(trigger: {
  event: string;
  when?: StoredEventTrigger['when'];
}): { pointer: string; detail: string }[] {
  const entry = catalogueEntry(trigger.event);
  if (!entry) {
    return [
      {
        pointer: '/trigger/event',
        detail: `${trigger.event} isn't an event automations can fire on; GET /v1/automation-events lists them.`,
      },
    ];
  }
  if (!trigger.when) return [];
  const names = fieldNamesOf(entry);
  return conditionProblems(trigger.when, '/trigger/when', (name) =>
    names.includes(name)
      ? null
      : `Unknown field ${name}: ${entry.event} has ${names.join(', ')}.`,
  );
}

/** What of an automation matching an event looks at. */
export interface EventAutomation {
  id: string;
  projectId: string;
  trigger: StoredEventTrigger;
  serviceAccountId: string;
}

/**
 * Whether an event fires an event trigger, and with which repository link
 * (the trigger's, else the project's link the event came with); null when
 * it doesn't fire (docs/automations.md, The platform's events). Loop rules
 * first: an event Kairos caused (its actor, or acting for it) never fires;
 * one a service account caused, or Aether-os's own bot, only with
 * `includeServiceAccounts`, and never the automation whose own account
 * caused it. Then the automation's project must be the event's, and
 * `when` must hold over its fields.
 */
export function matchesEvent(
  automation: EventAutomation,
  entry: CatalogueEntry,
  event: DomainEvent<unknown>,
  fields: Record<string, string>,
): { linkId: string | null } | null {
  const { trigger } = automation;
  if (trigger.event !== entry.event) return null;
  const actor = event.actor;
  if (actor?.sub === KAIROS_SERVICE || actor?.act?.sub === KAIROS_SERVICE) {
    return null;
  }
  const byServiceAccount =
    actor?.sub_type === 'service_account' ||
    (entry.byAetherOs?.(event.payload) ?? false);
  if (byServiceAccount && !trigger.includeServiceAccounts) return null;
  if (actor?.sub === automation.serviceAccountId) return null;
  const project = entry
    .projects(event)
    .find(({ projectId }) => projectId === automation.projectId);
  if (!project) return null;
  if (
    trigger.repositoryLinkId &&
    project.linkId &&
    trigger.repositoryLinkId !== project.linkId
  ) {
    // A push to another of the project's repositories.
    return null;
  }
  if (trigger.when && !holds(trigger.when, fields)) return null;
  return { linkId: trigger.repositoryLinkId ?? project.linkId };
}
