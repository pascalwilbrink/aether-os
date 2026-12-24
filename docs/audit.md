# The audit log (Mnemon)

**Status:** built (first form, 2026-12-24): Mnemon records every organization's events, its API lists them, and Atlas shows them on its Audit log page. What it doesn't cover yet is under [Not yet](#not-yet).

An organization's owners and admins need one place that answers *who did what, when, and on whose behalf*, across every service: who changed a member's role, who published an agent version or a policy set, which automation started a task, who approved the work. Until now each service kept its own trail, or none (Episteme's governance audit is one service's, for its knowledge).

## The idea: the events are the record

Every service already publishes each change it makes as an event through its transactional outbox (`events.md`), in the same transaction as the change: an event is never lost, and never sent for a change that was rolled back. The envelope says what an audit entry needs:

| Envelope | In the audit entry |
|---|---|
| `actor` (`sub`, `sub_type`, `act.sub`) | Who did it (a user, a service account, a platform service) and on whose behalf (`act`: Kairos for an automation's account, Hephaestus for a task's) |
| `organizationId`, `projectId` | Whose it is |
| the exchange (`<service>.events`) | Which service recorded the change |
| `eventType`, `aggregateId`, `aggregateVersion` | What changed, and which version of it |
| `occurredAt` | When (the producer's clock) |
| `payload` | The details, IDs and states (thin, never secrets) |

So the audit log is one more consumer: **Mnemon** (after the *mnēmōn*, the official who kept the record of a Greek city's transactions and decisions) binds a queue to every service's exchange with `#` (every event, new types included, without anyone keeping a list) and keeps each event as an entry. Nothing in the producing services changes, and a change that publishes no event is the one thing the log can't see (below).

Krepis makes this possible with two small additions (`../krepis/CLAUDE.md`, `event/`): `'#'` as a subscription's routing key, and `EVENT_RECEIVED`, a local event every consumed event is also emitted as (with its producing service), for a handler of every event.

## What's recorded

- **Every event of every service but Pistis** (`agora`, `episteme`, `ergon`, `hephaestus`, `initium`, `kairos`, `kriterion`, `polis`, `proxenos`, `pylon`, `seshat`, `themis`). Pistis publishes only its user events, which are platform-wide and carry names and email addresses, and go to Polis alone (`events.md`).
- **Only an organization's:** an event without `organizationId` (platform-level) isn't recorded: no organization could read it.
- **Once:** the entry's ID is the event's `eventId`; the inbox already skips a redelivery, and the entry's primary key skips one replayed after the inbox forgot it.
- **The payload, capped:** payloads are thin, but a few carry content (Agora's skill events carry the version's files). One up to 16 KiB as JSON is kept whole; a larger one keeps only its top-level fields of up to 256 characters each (IDs, states, numbers) and is marked `payloadTruncated`.
- **Append-only:** nothing changes or deletes an entry but its retention.

## Retention

Entries are kept **400 days** (`AUDIT_RETENTION_DAYS`), a year and some for a yearly review, then deleted in batches by a daily pruner (instances share it, `FOR UPDATE SKIP LOCKED`). Per-organization retention, and deleting an organization's entries when it's deleted (Polis has no `organization.deleted` yet), are for later.

## Who may read it

`org:audit:read`, for **owners and admins** (Krepis's permission table). The log shows every project's changes, so it isn't filtered by project access: an admin is an admin of every project already.

## The API (`../contracts/mnemon.openapi.yaml`)

- `GET /v1/organizations/{organizationId}/audit-entries`: newest first (by `occurredAt`, then ID), a cursor page (`limit` up to 100), filtered by `projectId`, `service`, `eventType` (exact, or a prefix ending in `.`: `task.`), `actor` (a `sub`, matched as the actor or the one it acted for), `aggregateId`, and `from` / `to` (`occurredAt`).
- `GET /v1/organizations/{organizationId}/audit-entries/{entryId}`: one entry.

No writes: entries come only from events.

## Atlas

Atlas's **Audit log** page (`/audit`, `../ui/atlas/CLAUDE.md`) lists the entries a page at a time with the filters above, each as a line: when, who (named from Polis's members, persons and Pistis's service accounts; a platform service by its name), on whose behalf, what happened in words (the event type, `task.succeeded` as "Task succeeded"), its project, and the payload folded.

## Not yet

- **Changes without an event:** Pistis's service accounts and API keys (created, disabled, revoked) and its sign-ins, successful or failed, publish nothing; neither do Loculus's files, nor reads of anything. Each needs its service to publish an event first (Pistis's would go to their own routing keys, without personal data, so Mnemon could bind them).
- **Exporting:** to a SIEM or as a file (CSV, JSON Lines).
- **Per-organization retention** and deleting an organization's entries.
- **Tamper evidence:** a hash chain over entries, so a deleted or changed row shows.
