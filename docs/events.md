# Events and commands

The messages Aether-os services exchange over RabbitMQ: the envelope, the conventions, and the catalogue of events and commands agreed so far.

Status: agreed conventions and envelope, documentation only. Sections marked **Proposal** are not agreed yet. This catalogue is the source until the AsyncAPI specs exist: when a service starts publishing, its part of the catalogue moves into `contracts/<service>.asyncapi.yaml` (see `../contracts/README.md`), types are generated from it, and this page links there.

## Conventions

| | Convention |
|---|---|
| Events | Facts that happened, in the past tense or as a state: `task.succeeded`, `membership.revoked`. Published to the producer's topic exchange `<service>.events`; the routing key is the event type. |
| Commands | Requests to a specific service: `task.create`, `task.cancel`, `work-item.create`, `work-item.transition`. Sent to `<service>.commands`, a direct exchange owned by the receiver; routing key is the command name. The outcome comes back as events, never as a reply. |
| Queues | Each consumer owns a durable queue per purpose (`<consumer>.<producer>-events`, e.g. `hephaestus.polis-events`), bound to the routing keys it needs. |
| Audit | **Mnemon** binds `#` on every producer's exchange (on Pistis's only its organization events: `service-account.*`, `api-key.*`, `sign-in.*`) and records each event with an organization in the audit log (`audit.md`), so it isn't listed among each event's consumers below. An event is therefore what an audit entry says: keep its `actor` the principal who made the change and its payload free of secrets. |
| Delivery | At least once. Producers use the transactional outbox; consumers deduplicate on `eventId`. |
| In code | Services only emit and handle **local events**; Krepis's messaging module bridges them to and from RabbitMQ (see `engineering.md`, Events in code). |
| Ordering | Not guaranteed. Per aggregate, `aggregateVersion` increases; a consumer ignores an event older than the version it already applied. |
| Failures | A message that keeps failing is retried with backoff (delayed retry queues), then parked in the queue's dead-letter queue for inspection. It never blocks the queue. |
| Trace context | `traceparent` (and `tracestate`) in AMQP headers, copied on publish and restored on consume. |

## Envelope

Every event and command uses the Krepis `DomainEvent` shape. **`DomainEvent` in Krepis gets the new fields** (`schemaVersion`, `organizationId`, `projectId`, `actor`), so the domain event and the published message are the same thing, with no separate envelope at the outbox:

```jsonc
{
  "eventId": "<uuid>",              // deduplication key; for a command, also its idempotency key
  "eventType": "task.succeeded",
  "schemaVersion": 1,
  "aggregateId": "<task id>",
  "aggregateVersion": 7,
  "occurredAt": "2026-11-14T10:00:00Z",
  "organizationId": "<organization id>",  // absent only for platform-level events
  "projectId": "<project id>",            // when the aggregate is project-scoped
  "actor": { "sub": "<principal>", "sub_type": "user" | "service_account" | "service", "act": { "sub": "<on behalf of>" } },
  "payload": { }
}
```

Rules:

- **Thin, not secret.** Payloads carry IDs, states and the few fields consumers need to act without calling back. Never secrets, prompts, artifact content or personal data beyond IDs; consumers fetch details through the API with their own permissions. **The one exception is Pistis's user events**, which carry a user's display name and email address: Polis links persons to users by email address and must keep its copy current without calling Pistis for every change. They go only to `pistis.events`, are consumed only by Polis, and stay out of logs and traces. Pistis's organization events on the same exchange (service accounts, API keys, sign-ins) carry IDs only, and Mnemon binds just their routing keys.
- **Tenancy is in the envelope**, so consumers can route, filter and check tenancy without parsing the payload. A consumer must never act on a resource in an organization other than the one in the envelope.
- **Versioning:** within a `schemaVersion` only additive, optional changes. A breaking change is a new `schemaVersion`; the producer publishes both versions until every consumer has moved.

## Catalogue

### Pistis (`pistis.events`)

| Event | Payload | Consumers |
|---|---|---|
| `user.created` / `user.updated` / `user.disabled` / `user.enabled` | The user as they are now (a snapshot): `userId`, `displayName`, `email`, `status`; `aggregateVersion` is the user's version (1 when created, one more per change), so consumers keep the newest; `organizationId` and `projectId` null (users are platform-wide). `user.updated` is also re-sent for every user, at the same version, by `POST /v1/users/announce` (the backfill) | Polis (its copy of users, and persons' links) |
| `user.deleted` | `userId` only: the account was erased (`deletion.md`, Erasing a person's account); `aggregateVersion` the tombstone's version, also re-sent by `POST /v1/users/announce` | Polis (its copy, memberships, persons' links), Kerykes (the user's notifications and preferences) |
| `service-account.created` / `service-account.disabled` / `service-account.enabled` | `serviceAccountId`, `name`, `status`, at the account's `version`; its organization | Mnemon (`audit.md`) |
| `api-key.created` / `api-key.revoked` | `apiKeyId`, `serviceAccountId`, `name`, `prefix`, `expiresAt` (never the key or its hash); the key is the aggregate (1 created, 2 revoked) | Mnemon |
| `sign-in.succeeded` | `userId`, `clientId`, `method` (`password`, `external`, `session`), `provider`; the organization an app was granted at consent; the actor is the person | Mnemon |
| `sign-in.failed` | `userId`, `clientId`, `method`, `provider`, `reason` (`invalid_credentials`, `user_disabled`); only for a member of the organization asked for; actor null | Mnemon |

### Polis (`polis.events`)

**Published** since Polis's outbox landed, and **consumed by Hephaestus** (`hephaestus.polis-events`: the organization and project events, for its copy of their status); the contract is `../contracts/polis.asyncapi.yaml`, which is the source for these events from now on (membership payloads also carry `membershipId`). `organization.deleted` is published once an organization's grace period ends, and `project.deleted` when an archived project is deleted (`deletion.md`); every service purges what it keeps for either (Krepis's `TenantPurgeModule`). Project memberships are published as their own events (below), not as `membership.*` with a project scope.

| Event | Payload | Consumers |
|---|---|---|
| `organization.created` | `organizationId`, `slug` | Pistis, Iris |
| `organization.suspended` / `organization.reactivated` | `organizationId`, `reason` | Every service (reject writes / resume) |
| `organization.deletion-requested` | `organizationId`, `deleteAfter` | Hephaestus (refuse writes, as suspended); later Kerykes (the owners) |
| `organization.deletion-cancelled` | `organizationId`, `reason` (null) | Hephaestus (resume) |
| `organization.deleted` | `organizationId` | Every service (purge the organization's data, Krepis's `TenantPurgeModule`, `deletion.md`), then `tenant-purge.completed` |
| `tenant-purge.completed` (every service's own exchange) | `organizationId`, `projectId` (null for the organization), `service`, `deletedRows` | Polis (purges its own rows once every service has); `../contracts/tenant-purge.asyncapi.yaml` |
| `project.created` / `project.archived` / `project.deleted` | `projectId` (and on `project.created` its `departmentId`, or null) | Hephaestus, Kairos, Themis, Seshat |
| `person.created` / `person.updated` / `person.deleted` | `personId`, and `userId` (the linked Pistis user, or null) and `departmentIds` on created and updated; IDs only, no personal data. `person.updated` is also re-sent for every person, at the same version, by `POST /v1/persons/announce` (the backfill) | Ergon (whom work can be assigned to); later Kerykes, Seshat |
| `person-account.deleted` | `personId`, `userId`: the person's user erased their account, and the person is unlinked (`deletion.md`); the person is the aggregate | Kerykes (`person_account_deleted` to the owners and admins) |
| `team.created` / `team.updated` / `team.archived` | `teamId`, `departmentIds` | Ergon (`team.archived`: ends the team's assignments); later Kerykes, Iris |
| `team-member.added` / `team-member.removed` | `teamId`, `personId`; removed also when the person was deleted | later Kerykes, Iris |
| `agent-placement.changed` | `agentId` (Agora's, the aggregate), `departmentId` (or null), `teamIds`; also when only its responsibilities changed, or their owner was deleted (read them from Polis) | later Iris, Ergon |
| `project.department-changed` | `projectId`, `from`, `to` (department IDs or null) | Seshat (which department's knowledge a project sees) |
| `department.created` / `department.updated` / `department.archived` | `departmentId` (and `slug` on `department.created`) | Seshat (planned), Iris |
| `membership.granted` | `principal`, `scope` (organization or project), `roles` | Pistis, Iris, Kerykes |
| `membership.role-changed` | `principal`, `scope`, `from`, `to` (role lists) | every service (Krepis's `AccessChanges`: refuses tokens issued before it, `identity.md` Revocation); Kerykes updates its recipient copy |
| `membership.revoked` | `principal`, `scope` | every service (`AccessChanges`, as above); Kerykes updates its recipient copy |
| `project-membership.granted` | `membershipId`, `principal`, `scope` (`project`: organization and project), `role` | Pistis, Iris, Kerykes |
| `project-membership.role-changed` | `membershipId`, `principal`, `scope`, `from`, `to` (one role each); also when a lowered organization role capped the grant | every service (`AccessChanges`); Kerykes |
| `project-membership.revoked` | `membershipId`, `principal`, `scope`; also when the organization membership went | every service (`AccessChanges`); Kerykes |

### Agora (`agora.events`)

Agents' events have the agent as their aggregate, skills' the skill; its version grows by one per event (`../contracts/agora.asyncapi.yaml`).

| Event | Payload | Consumers |
|---|---|---|
| `agent.created` | `agentId`, `name`, `description`, `createdBy`, `createdAt`; re-sent at version 1 for every agent, followed by `agent.archived` at the current version for an archived one, by `POST /v1/agents/announce` (the backfill) | Hephaestus (its copy of agents), Ergon (agents work can be assigned to) |
| `agent.archived` | `agentId` | Hephaestus (no new tasks), Kairos, Ergon (ends the agent's assignments) |
| `agent-version.published` | `agentId`, `agentVersionId`, `policySetVersionId` (null until Agora pins one of Themis's), `previousVersionId`, `version` (the whole version) | Hephaestus (its copy: new tasks pin it), Pylon (the pin, for model policy), Kairos, Kriterion. Re-sent with `agent-version.deprecated` by `POST /v1/agents/announce` for every published and deprecated version (older ones at version 1, so a copy stores them deprecated; the latest at the agent's version) |
| `agent-version.deprecated` | `agentId`, `agentVersionId` | Kairos (warn about automations still using it) |
| `agent-version.trial-opened` | `agentId`, `agentVersionId`, `policySetVersionId`, `version` (the whole draft) | Hephaestus (its copy: Kriterion's evaluation tasks may pin it), Pylon (the pin). A draft opened for evaluation (`../docs/skill-evolution.md`, Trial versions); not replayed by the backfill |
| `agent-version.trial-closed` | `agentId`, `agentVersionId` | Hephaestus (no new task pins it). Not sent when the draft is published: `agent-version.published` supersedes the trial |
| `skill.created` | `skillId`, `name`, `createdBy`, `createdAt` (its first version follows) | Hephaestus (its copy of skills) |
| `skill.archived` | `skillId` | Hephaestus (new versions can't choose it) |
| `skill-version.published` | `skillId`, `skillVersionId`, `version` (the whole version, its files included: at most 1 MiB; its `provenance`: `manual` or `extracted` from a candidate) | Hephaestus (its copy: runs read it), Kriterion |
| `skill-version.deprecated` | `skillId`, `skillVersionId`, `version` | none yet (new agent versions can't choose it) |
| `skill-candidate.proposed`; the candidate is the aggregate, in the learning project (`skill-evolution.md`) | `candidateId`, `revision`, `skillId`, `name`, `baseVersion`, `agentId`, `source`, `proposedBy` | Kairos (automations on the catalogue) |
| `skill-candidate.checked` | `candidateId`, `revision`, `status` (`check_failed`, `evaluating`, `ready`), `errors` and `warnings` (`code`, `path`) | none yet |
| `skill-candidate.trial-opened` | `candidateId`, `revision`, `revisionId`, `skillId`, `name`, `description`, `files`, `fileCount`, `sizeBytes`, `trialAgentVersionId` | Hephaestus (the revision's files, for the trial version's runs) |
| `skill-candidate.evaluated` | `candidateId`, `revision`, `skillId`, `name`, `agentId`, `status` (`ready`, `below_bar`), `evaluation`, `reason`, `meetsBar`, `complete`, `comparisons` | Kerykes (`skill_candidate_ready`) |
| `skill-candidate.approved` | `candidateId`, `revision`, `skillId`, `skillVersionId`, `skillVersion`, `agentVersionIds` (the drafts), `acknowledgeUnevaluated`, `approvedBy` | none yet |
| `skill-candidate.rejected` / `.changes-requested` / `.withdrawn` | `candidateId`, `revision`, `by` | none yet |
| `skill-extraction.requested`; the extraction is the aggregate | `extractionId`, `reason` (`person`, `revision`), `agentId`, `skillId`, `candidateId`, the evidence (`projectId`, `taskIds`), `requestedBy` | none yet |
| `skill-extraction.ended` | `extractionId`, `status` (`succeeded`, `failed`), `taskId`, `candidateId`, `failure` | none yet |
| `skill-signal.declined`; Kriterion's signal is the aggregate (version 1), no project (`skill-evolution.md`, Signals) | `signalId`, `kind` (`opportunity`, `struggling`), `reason` (`not_configured`, `not_taken`, `weekly_limit`: the settings, never a signal dropped for its own sake), `agentId`, `skillName`, `skillVersion`, `projectId` (the evidence's) | Kerykes (`skill_signal_declined`, the owners and admins) |
| `council.created` | `councilId`, `key`, `name`, `description`, `createdBy`, `createdAt`; re-sent for every council at version 1 by `POST /v1/councils/announce` (the backfill) | Hephaestus (its copy), Ergon (whom work can be assigned to) |
| `council.archived` | `councilId`; re-sent at the council's current version for archived councils by the backfill | Hephaestus (no new sessions), Ergon (ends the council's assignments) |
| `council-version.published` | `councilId`, `councilVersionId`, `previousVersionId`, `version` (the whole version) | Hephaestus (its copy: new sessions use it) |
| `council-version.deprecated` | `councilId`, `councilVersionId` | Hephaestus |

### Themis (`themis.events`)

**Built** (`../contracts/themis.asyncapi.yaml`): the policy set is the aggregate; `projectId` is a project set's project. OPA doesn't need them: it polls the bundle, whose revision changes with every publish (`../themis/CLAUDE.md`).

| Event | Payload | Consumers |
|---|---|---|
| `policy-set.created` | `policySetId`, `scope`, `projectId`, `name`, `createdBy`, `createdAt` | (none yet) |
| `policy-set.updated` | `policySetId`, `name` | (none yet) |
| `policy-set.archived` | `policySetId` (its published version stops applying) | (none yet; Agora asks Themis about pins over HTTP) |
| `policy-set-version.created` | `policySetId`, `policySetVersionId`, `version` | (none yet) |
| `policy-set-version.published` | `policySetId`, `policySetVersionId`, `version`, `scope`, `previousVersionId` | (none yet) |
| `policy-set-version.deprecated` | `policySetId`, `policySetVersionId`, `scope` | (none yet) |

### Proxenos (`proxenos.events`)

Proxenos, the integrations service (see `git.md`), turns verified provider webhooks into normalized events. Built so far (`../contracts/proxenos.asyncapi.yaml`): `git.installation-changed`, `git.repository-linked`, `git.repository-unlinked`, `git.pull-request.updated`, `git.pushed`, and `github.issue.opened`, `github.issue.labeled` and `github.issue-comment.created`.

| Event | Payload | Consumers |
|---|---|---|
| `github.issue.opened`, `github.issue.labeled`, `github.issue-comment.created` | `webhookDeliveryId` and `deliveryId`, `repositoryId`, `repository`, `projectIds` and `links` (project and link ID: a task's `repository.linkId`), the issue's `number`, `title`, `url`, `labels`, `isPullRequest`, the `label` added or `commentId`, `author` (who did it), `authorPermission` (their role on the repository, or null when GitHub couldn't say: untrusted), `fromAetherOs`. The full payload (body, comment) is fetched from Proxenos when needed (`GET …/webhook-deliveries/{webhookDeliveryId}`) | Kairos (triggers) |
| `git.installation-changed` | `installationId`, `provider`, `externalId`, `account`, `status`, `repositoriesAdded` / `repositoriesRemoved` (`repositoryId`, `fullName`) | Hephaestus, Kairos |
| `git.repository-linked` | `linkId`, `projectId`, `repositoryId`, `fullName` | Hephaestus, Iris, Seshat (indexes its documents) |
| `git.repository-unlinked` | the same, and `reason` (`unlinked`, or `repository-removed` when the installation lost it) | Hephaestus, Iris, Seshat (retires its documents) |
| `git.pull-request.updated` | `repositoryId`, `repository`, `projectIds` and `links` (the projects the repository is linked to, each with its link, as on `git.pushed`), `number`, `url`, `state` (`open`, `closed`, `merged`), `branch`, `baseBranch`, `headSha`, `mergedAt`, `fromAetherOs` | Hephaestus (artifact `state`, branch cleanup), Kairos (event triggers, workflows' event steps), Ergon (a linked pull request's state) |
| `git.pushed` | `webhookDeliveryId`, `deliveryId`, `repositoryId`, `repository`, `projectIds`, `links`, `branch`, `before`, `after`, `fromAetherOs`; pushes to the default branch only, the delivery as aggregate | Seshat (repository documents read again) |

### Kairos (`kairos.events`)

| Event | Payload | Consumers |
|---|---|---|
Published (`../contracts/kairos.asyncapi.yaml`): `automation.triggered`, with the run as its aggregate, and a workflow run's `workflow-run.started`, `.approval-requested` and `.ended` (`workflows.md`), with the workflow run as theirs. Kairos consumes Proxenos's issue events, Ergon's `work-assignment.changed` and its answers to work steps' commands (`work-item.created`, `.create-rejected`, `.transition-completed`, `.transition-rejected`) and Hephaestus's `task.created` / `task.create-rejected` / `task.cancelled` (`automations.md`, `workflows.md`), and the events of its catalogue for event triggers (`automations.md`, The platform's events): Ergon's `work-item.created`, `work-item.status-changed` and `work-execution.completed`, Proxenos's `git.pushed`, Seshat's `knowledge-item.proposed` and `.accepted`, Hephaestus's `task.awaiting-review` and `artifact.status-changed`, and Kriterion's `evaluation.completed`.

| Event | Payload | Consumers |
|---|---|---|
| `automation.triggered` | `automationId`, `runId` (the command's idempotency key), `triggerType`, `sourceEventId`, `webhookDeliveryId` | Iris (activity), Kriterion |
| `workflow-run.started` | `runId`, `workflowId`, `workflowVersionId`, `automationId` and `automationRunId` (null for a start by hand), `startedBy` (who started it by hand), `workItemId` (Ergon's work that started it) | Iris (activity), Ergon (an execution of the work item it names) |
| `workflow-run.approval-requested` | `runId`, `workflowId`, `automationId` (null for a start by hand), `stepRunId` (decided at `…/steps/{stepRunId}/approve` or `/reject`), `stepKey`, `title`, `timeoutAt` | Kerykes (`kerykes.kairos-events`: the project's approvers, `notifications.md`) |
| `workflow-run.ended` | `runId`, `workflowId`, `status` (`succeeded`, `failed`, `cancelled`), `failureCode` | Iris (activity), Ergon (how its execution ended) |

Kairos sends `task.create` commands to Hephaestus when an automation fires or a workflow reaches a task step, and `task.cancel` when a workflow run is cancelled (below).

### Hephaestus (`hephaestus.events`)

Published so far (`../contracts/hephaestus.asyncapi.yaml`): `task.created` (with `taskTemplateId` and `taskTemplateVersion`), `task.status-changed`, `task.succeeded` (with `primaryArtifactId` and `artifactIds`), `task.failed`, `task.cancelled`, `task.awaiting-review`, `task.verified`, `task.agent-reviewed`, `artifact.created`, `artifact.status-changed`, `artifact.delivery-changed`, `task.feedback-recorded`, `task.feedback-withdrawn`, `task.outcome-recorded`, `task.outcome-announced` (`outcomes.md`), `session.started`, `session.ended`, `deliberation-round.concluded` and `council-plan.proposed`, with the payloads in that spec (without costs, partial artifact IDs or automations, which don't exist yet). The rest come with the parts of the lifecycle that produce them. **Consumed by Kerykes** (`kerykes.hephaestus-events`): `task.awaiting-review`, `task.failed`, `task.succeeded`, `task.paused`, `council-plan.proposed` and `budget.threshold-reached`; and Polis's `membership.*` and `project-membership.*` (`kerykes.polis-events`). **Consumed by Kairos** (`kairos.hephaestus-events`): `task.created`, `task.create-rejected`, `task.cancelled` (a workflow's task step), and `task.failed`, `task.succeeded` and `task.paused` for task outcome triggers (`automations.md`, Task outcomes), which is why those three carry the task's `agentId`.

| Event | Payload | Consumers |
|---|---|---|
| `task.created` | `taskId`, `parentTaskId`, `topLevelTaskId`, `automationId`, `agentVersionId`, `taskTemplateVersion`, `idempotencyKey`, `workContext` (the Ergon work item it's done for, or null) | Kairos (correlate its command), Kriterion (an evaluation's result), Iris, Ergon (a task with a `workContext` becomes an execution of its work item) |
| `task.create-rejected` | `idempotencyKey`, `code`, `message` | Kairos, Kriterion, Agora (extractions) |
| `skill-candidate.submitted` | `submissionId`, `taskId`, `executionId`, `agentId`, `skillName`, `candidateId`, `rationale`, `files` (a curator's `propose_skill`, `skill-evolution.md`) | Agora (the candidate or its next revision) |
| `task.status-changed` | `taskId`, `from`, `to`, `reason` | Iris, Ergon (its executions' status; its work item follows the task's review) |
| `task.awaiting-review` | `taskId`, `topLevelTaskId`, `requestedBy`, draft artifact IDs, `round` | Kerykes, Iris, Kriterion |
| `task.verified` | `taskId`, `executionId`, `round`, per-criterion `key` and `outcome` | Kriterion |
| `task.agent-reviewed` | `taskId`, `executionId`, `round`, the reviewing agent and its version, `outcome`, `sentBack`, how many `blocking` findings and `notes` (`agent-reviews.md`) | Nobody yet (Kriterion later) |
| `task.succeeded` | `taskId`, `requestedBy`, `primaryArtifactId`, `artifactIds`, `approvedBy` (who approved the primary artifact, or null), `costUsd` | Kriterion, Kairos, Iris, Kerykes, Ergon (its work item to `in_review`, or `done` when a person approved the result) |
| `task.failed` | `taskId`, `topLevelTaskId`, `requestedBy`, `automationId`, `failureReason`, `partialArtifactIds` | Kriterion, Kairos, Iris, Kerykes, Ergon |
| `task.cancelled` | `taskId`, `cancelledBy` | Kairos, Iris, Ergon, Kriterion |
| `task.paused` / `task.resumed` | `taskId`, `topLevelTaskId`, the budget `scope` that ran out | Kerykes, Kairos, Iris |
| `artifact.created` | `artifactId`, `taskId`, `kind`, `status`, `primary` | Iris, Kriterion, Ergon (a primary artifact of a task for a work item, linked as its output) |
| `artifact.status-changed` | `artifactId`, `from`, `to`, `revisionOf` | Iris, Kriterion, Ergon (a linked artifact's state) |
| `artifact.delivery-changed` | `artifactId`, `taskId`, `kind` (`pull_request`), `state`, when it changed (`outcomes.md`) | Kriterion (outcomes) |
| `task.feedback-recorded` / `task.feedback-withdrawn` | `feedbackId`, `taskId`, `agentVersionId`, `rating`, `previousRating`; never the comment (`outcomes.md`) | Kriterion (outcomes) |
| `task.outcome-recorded` | `taskId`, `agentVersionId`, `status`, `executions`, `pausedSeconds`, `reviewWaitSeconds`, the skills read and the knowledge used (`outcomes.md`) | Kriterion (outcomes) |
| `task.outcome-announced` | A finished task's whole outcome (IDs, origin, times, status, verification, agent reviews, people's decisions, the pull request's state, ratings, executions, waits, skills and knowledge), on the task's aggregate at its current version; one per finished task from `POST /v1/task-outcomes/announce` (the backfill, `outcomes.md`) | Kriterion (outcomes: taken whole, earlier events left out) |
| `artifact.deleted` | `artifactId` | Iris, Kriterion |
| `session.started` | `sessionId`, `agentId` (a council session's facilitator), `agentVersionId`, `councilId`, `councilVersionId` (`councils.md`), `startedBy` (`interaction.md`) | later Iris |
| `session.ended` | the same, and `reason` (`closed`, `idle`); usage is Pylon's, per session | later Iris |
| `deliberation-round.concluded` | `sessionId`, `councilId`, `councilVersionId`, `roundId`, `number`, `question`, `participants` (in order), `conclusion` (null when the next round closed it without one) (`councils.md`) | later Seshat (decisions), Kriterion |
| `council-plan.proposed` | `sessionId`, `councilId`, `councilVersionId`, `planId`, `number`, `title`, `entries` (how many tasks it would make), `startedBy` (who reviews it) (`councils.md`) | Kerykes (a plan to review) |
| `document.version-published` | document reference (`documentId`, `version`, `objectKey`, `sha256`) | Seshat (index), Iris |
| `document.deleted` | `documentId` | Seshat, Loculus cleanup |

### Pylon (`pylon.events`)

The model gateway's budgets (`pylon.md`, `../contracts/pylon.asyncapi.yaml`), with the budget as aggregate (Hephaestus published `budget.threshold-reached` until step 2). No per-call events.

| Event | Payload | Consumers |
|---|---|---|
| `budget.threshold-reached` | `budgetId`, `scope`, `scopeId`, `limitUsd`, `spentUsd`, `windowStart` | Kerykes, Iris |
| `budget.exhausted` | the same, once per window | Iris |
| `budget.changed` | `budgetId`, `scope`, `scopeId`, `limitUsd` | Hephaestus later (it checks its paused tasks every round for now) |

### Seshat (`seshat.events`)

Every event has the knowledge item as its aggregate; the item's `revision` grows by one per event and is its `aggregateVersion` (`../contracts/seshat.asyncapi.yaml`, `knowledge.md`).

| Event | Payload | Consumers |
|---|---|---|
| `knowledge-item.proposed` / `.accepted` / `.rejected` / `.updated` / `.superseded` / `.retired` | `itemId`, `projectId` and `departmentId` (at most one of them; neither for the organization's, Episteme's), `type`, `status`, `version`, `sourceKind` (`episteme` for Episteme's knowledge), `supersededBy` | later Kerykes (proposals to review), Iris |
| `knowledge-item.indexed` | `itemId`, `projectId`, `departmentId`, `version`, `chunkCount` | later Iris |
| `knowledge-indexing.completed` | `resourceId`, `versionId`, `versionNumber`, `itemId`, `itemVersion`, `chunkCount`; the **Episteme resource** as aggregate, its `version` as read | Episteme (the version's `indexing`) |
| `knowledge-indexing.failed` | `resourceId`, `versionId`, `versionNumber`, `error` (Episteme refused for good; not answering is retried by the inbox) | Episteme |

### Ergon (`ergon.events`)

Work management (`../ergon/CLAUDE.md`, `../contracts/ergon.asyncapi.yaml`). `work-item.*` have the work item as aggregate (its `version`), `work-assignment.changed` the assignment (1 started, 2 ended), `work-dependency.*` the dependency (1 created, 2 removed), `work-comment.*` the comment (its version: 1 written, one more per edit and the deletion), `work-artifact.*` the link (1 linked, 2 unlinked), `work-handoff.*` the handoff (1 requested, 2 decided), `work-queue.*` and `work-template.*` the queue or template (its `version`; a deleted queue's one more). `projectId` is null for work outside any project. Blocked is derived and has no event.

| Event | Payload | Consumers |
|---|---|---|
| `work-item.created` / `.updated` | `workItem` (`id`, `parentId`, `type`, `title`, `status`, `priority`, `needsReview`, `dueAt`, `source`); `.created` adds `idempotencyKey` when a `work-item.create` command made it (published again, as the work item is now, for a resent command); `.updated` adds `changedFields` | Kairos (event triggers); later Iris, Seshat |
| `work-item.create-rejected` | `idempotencyKey`, `automationId`, `code`, `message`; the command as aggregate | the sender (Kairos's work steps) |
| `work-item.transition-completed` | `idempotencyKey`, `automationId`, `workItemId`, `action`, `from`, `to`, `changed` (false when it was already there); the work item as aggregate | the sender (Kairos's work steps) |
| `work-item.transition-rejected` | `idempotencyKey`, `automationId`, `workItemId`, `code`, `message`; the command as aggregate | the sender (Kairos's work steps) |
| `work-item.status-changed` | `workItem`, `from`, `to`, `action`, `reason` (done and cancelled included) | Kerykes (`in_review`: the work's reviewers); later Kairos |
| `work-assignment.changed` | `change` (`started` / `ended`), `assignmentId`, `workItemId`, `workItemTitle`, `assignee` (`kind`: `person`, `team`, `agent` or `council`; `id`; `versionId`, agents only), `role`, `reason` | Kairos (`ergon.work-assigned` automations start the agent made responsible; other kinds start nothing), Kerykes (the person assigned) |
| `work-dependency.created` / `.removed` | `dependencyId`, `kind`, `fromWorkItemId`, `toWorkItemId` | later Iris |
| `work-comment.created` / `.updated` / `.deleted` | `commentId`, `workItemId`, `workItemTitle`, `authorSub` (never the text) | later Kerykes (who follows the work) |
| `work-artifact.linked` / `.unlinked` | `linkId`, `workItemId`, `role` (`input`, `output`, `reference`, `evidence`, `deliverable`), `artifactId`, `kind` (`file`, `pull_request`, `knowledge_item`, `task_artifact`, `link`), `title` | later Kerykes, Iris |
| `work-handoff.requested` / `.resolved` | `handoffId`, `workItemId`, `workItemTitle`, `kind` (`review`, `delegation`, `assistance`, `takeover`), `from` (who was responsible, or null), `to` (`kind`, `id`, `versionId`), `reason`, `status` (`requested`, `accepted`, `declined`, `cancelled`), `assignmentId` (the assignment accepting it made or kept) | later Kerykes (the person asked), Kairos (a takeover cancels the agent's task) |
| `work-execution.started` / `.completed` | `executionId`, `workItemId`, `executor` (`agent`: a Hephaestus task; `workflow`: a Kairos workflow run), `taskId` and `agentId` (a task's), `workflowRunId` and `workflowId` (a workflow run's), `status`, `failureReason`, `primaryArtifactId`; the execution as aggregate (1 started, one more per ending) | later Kerykes, Iris |
| `work-queue.created` / `.updated` / `.deleted` | `queueId`, `projectId`, `name`, `owner` (`kind`: `person` or `team`; `id`) | later Kerykes (the owner), Iris |
| `work-template.created` / `.updated` / `.archived` | `templateId`, `projectId` (null for the organization's), `name`, `status` (`active`, `archived`) | later Iris |

### Episteme (`episteme.events`)

Knowledge governance (`../episteme/CLAUDE.md`, `../contracts/episteme.asyncapi.yaml`), published by Episteme's resources, versions and reviews. Every event has the **resource** as aggregate and its `version` (one counter for the resource and its versions); `projectId` is its owning project, null for the organization's or a department's. IDs, states and checksums only: no titles, content or personal data.

| Event | Payload | Consumers |
|---|---|---|
| `knowledge-resource.created` / `.updated` / `.archived` | `resource` (`id`, `projectId`, `departmentId` (its owner), `knowledgeType`, `status`, `tags`, `scopes`, `stewards` by person ID, `publishedVersionId`, `latestVersionNumber`); `.updated` adds `changedFields`, `.archived` the `withdrawnVersionId` | Seshat (`.updated`, `.archived`: reads the resource again), later Kerykes, Iris, Atlas |
| `knowledge-resource.deleted` | `resourceId` (one never published) | Seshat (retires its item, if any), later Iris, Atlas |
| `knowledge-version.created` | `resourceId`, `version` (`id`, `number`, `state`, `checksum`, `basedOnVersionId`) | later Iris, Atlas |
| `knowledge-version.submitted` / `.approved` / `.rejected` | `resourceId`, `version`, `reviewId` | later Kerykes (reviews waiting), Iris, Atlas |
| `knowledge-version.returned` | `resourceId`, `version`, `reviewId`, `reason` (`changes_requested`, `withdrawn`) | later Kerykes (the author) |
| `knowledge-version.published` | `resource`, `version`, `previousVersionId` | Seshat (indexes it where the resource belongs, reading it from Episteme's API, and answers with `knowledge-indexing.*`), later Kerykes |
| `knowledge-version.withdrawn` | `resourceId`, `version`, `reason` (`superseded`, `resource_archived`) | Seshat (reads the resource again: its item holds only the published version) |

### Invitations

From `invitations.md`. On `polis.events`, with the invitation as aggregate, each with `invitationId`, `personId` and `invitedBy`: `person-invitation.created` (adds `role`, `expiresAt`), `.accepted` (adds `userId`, `role`, `membershipId`, null when they were a member already), `.revoked` (adds `reason`: `revoked`, `inviter_lost_access`, `person_deleted`) and `.expired`. Also `organization-settings.updated` (`organizationId`, `changed`, `invitations`), for the `requireVerifiedEmail` setting. Pistis's user events carry `emailVerified`. Consumers: Kerykes (`.created`: the email to the invited address; `.accepted`, `.expired`: the inviter), later Atlas.

### Initium (`initium.events`)

Onboarding (`../initium/CLAUDE.md`, `../contracts/initium.asyncapi.yaml`). Every event has the **onboarding** as aggregate and its `version`; `organizationId` is null until its organization exists. IDs and states only: no names, email addresses or keys.

| Event | Payload | Consumers |
|---|---|---|
| `onboarding.started` | `onboardingId`, `userId` | none yet |
| `onboarding.step-finished` | `onboardingId`, `userId`, `step` (`organization`, `structure`, `project`, `modelKey`, `invitations`), `outcome` (`done`, `skipped`), `createdIds` (what it created in Polis) | later Kerykes, Iris |
| `onboarding.completed` / `.abandoned` | `onboardingId`, `userId`, `steps` (each step's status) | none yet |

### Learning, council sessions and meetings (Proposal)

Councils (`councils.md`) add Hephaestus's `council-session.started` / `.ended`; `deliberation-round.concluded` and `council-plan.proposed` are built (above).

From `learning.md`, `knowledge.md`, `skills.md` and `interaction.md`; none are published yet.

| Producer | Event | Payload | Consumers |
|---|---|---|---|
| Hephaestus | `task.feedback-recorded` | `taskId`, `artifactId`, `rating`, `givenBy` | Kriterion, Iris |
| Hephaestus | `task.outcome-recorded` | `taskId`, `agentVersionId`, `taskTemplateVersion`, skill versions and knowledge items used, verification rounds, review and delivery outcome, `costUsd` (IDs and numbers, no content) | Kriterion, Kairos (skill extraction triggers) |
| Proxenos | `meeting.scheduled` / `.started` / `.failed` | `meetingId`, `projectId` | Iris |
| Proxenos | `meeting.transcript-ready` | `meetingId`, `projectId`, `fileId`, participants' display names | Kairos (meeting automations), Iris |

### Kriterion (`kriterion.events`)

| Event | Payload | Consumers |
|---|---|---|
| `evaluator.created` | `evaluatorId`, `name`, `createdBy`, `createdAt` (`projectId` null, as for every evaluator event) | none yet |
| `evaluator.updated` / `.archived` | `evaluatorId` (`.updated`: `name`) | none yet |
| `evaluator-version.created` / `.published` | `evaluatorId`, `evaluatorVersionId`, `version` (`.published`: `previousVersionId`, the one it deprecated) | none yet |
| `evaluator-version.deprecated` | `evaluatorId`, `evaluatorVersionId` | none yet |
| `judgement.recorded` | `judgementId`, `taskId`, `executionId`, `round`, `criterionKey`, `evaluatorId`, `evaluatorVersionId`, `threshold`, `score`, `passed` (no reasoning, no content; the envelope's `projectId` the task's) | none yet (later Kriterion's own quality per version) |
| `suite.created` | `suiteId`, `name`, `createdBy`, `createdAt` (`projectId` null, as for every suite event) | none yet |
| `suite.updated` / `.archived` | `suiteId` (`.updated`: `name`) | none yet |
| `suite-version.created` | `suiteId`, `suiteVersionId`, `version`, `cases` (how many) | none yet |
| `evaluation.started` | `evaluationId`, `suiteId`, `suiteVersionId`, `agentId`, `agentVersionId`, `repetitions`, `tasks` (the envelope's `projectId` the evaluation's) | none yet |
| `evaluation.completed` | `evaluationId`, `suiteId`, `suiteVersionId`, `agentId`, `agentVersionId`, `summary` (counts and rates, `../kriterion/CLAUDE.md`) | none yet (**Proposal**: Agora to show quality per version, Iris) |
| `agent-version.regression-detected`; the regression is the aggregate, no project | `regressionId`, `agentId`, `agentVersionId`, `previousAgentVersionId`, `measure` (`successRate` or `firstRoundPassRate`), `version` and `previous` (`hits`, `count`), `sameTemplates` | Kerykes (`agent_regression`, the owners and admins) |
| `skill-opportunity.detected`; the opportunity is the aggregate, no project (`skill-evolution.md`, Signals) | `opportunityId`, `agentId`, `taskTemplateId`, `windowStart`, `outcomes`, `withoutSkill`, `projectId` (the evidence's), `taskIds` (the best ten), `suiteTaskIds` (the agent's other finished tasks from the template in the window, latest first, at most 50: a target suite) | Agora (an extraction, when `extractFrom` takes it), Kairos (catalogue) |
| `skill-version.struggling`; the signal is the aggregate, no project | `strugglingId`, `skillName`, `skillVersion`, `windowStart`, `firstRoundPassRate` (`hits`, `count`), `agentId`, `projectId`, `taskIds` (its first rounds failed) | Agora (an improvement, under `strugglingBelow`), Kairos (catalogue) |
| `evaluation-comparison.started`; the comparison is the aggregate (1 started, 2 ended), its project | `idempotencyKey` (on all three: the `evaluation-comparison.create` command's ID, null for one started over HTTP), `comparisonId`, `suiteId`, `suiteVersionId`, `agentId`, `baselineAgentVersionId`, `candidateAgentVersionId`, `baselineEvaluationId`, `candidateEvaluationId` | Agora |
| `evaluation-comparison.completed` | the IDs above but the evaluations', `cases`, and the verdicts (`better`, `worse`, `no_clear_difference`, `too_few`) on `passRate`, `firstRoundPassRate`, `meanJudgeScore`, `meanRounds` | Agora (its candidates' comparisons, by `idempotencyKey`) |
| `evaluation-comparison.cancelled` | `comparisonId`, `agentId`, `baselineAgentVersionId`, `candidateAgentVersionId`, `reason` (`requested` or `cost_limit`), `cancelledBy` | Agora |
| `evaluation-comparison.create-rejected` | `idempotencyKey`, `suiteId`, `agentId`, `candidateAgentVersionId`, `code`, `message`: a command that can never succeed (an unknown or archived suite, a version Hephaestus won't run, `FORBIDDEN` from anything but a service) | Agora |
| `suite.created-from-tasks`; the command is the aggregate (version 1), no project | `idempotencyKey` (the `suite.create-from-tasks` command's ID), `suiteId`, `suiteVersionId`, `version`, `used`, `skipped`: answered again, with the same suite, for a command delivered again | Agora (an opportunity's target suite) |
| `suite.create-from-tasks-rejected` | `idempotencyKey`, `code` (`SUITE_VERSION_INVALID` when no task could be a case, `VALIDATION_FAILED`, `FORBIDDEN` from anything but a service, Polis's refusals), `message` | Agora (logged: the candidate is judged on the regression suite alone) |
| `evaluation.cancelled` | `evaluationId`, `suiteId`, `suiteVersionId`, `agentId`, `agentVersionId`, `reason` (`requested` or `cost_limit`), `cancelledBy`, `costUsd` (at the last check), `maxCostUsd` | none yet |

Kriterion consumes Hephaestus's `task.created`, `task.create-rejected`, `task.verified`, `task.succeeded`, `task.failed`, `task.cancelled` and `task.awaiting-review` (`kriterion.hephaestus-events`) for its evaluations, and sends Hephaestus `task.create` commands, one per evaluation result (the result's ID as `eventId`), and `task.cancel` for an evaluation's unfinished tasks when it's cancelled. It accepts `evaluation-comparison.create` on `kriterion.commands` (Agora's candidates, `skill-evolution.md`: a suite, the agent's baseline and candidate versions, the project and service account, repetitions and a cost limit; the command's ID is the comparison's idempotency key), answered with `evaluation-comparison.started` or `.create-rejected`, and `suite.create-from-tasks` (`name`, `description`, `taskIds` 1 to 100, `exclude`: a new suite and its first version from finished tasks, as `POST …/suites` and `…/versions/from-tasks`; the suite keeps the command's ID, so a redelivered command makes none), answered with `suite.created-from-tasks` or `.create-from-tasks-rejected`.

### Archeion (`archeion.events`)

The aggregate is the template or starter kit (`aggregateVersion` its `version`); `projectId` is null. IDs, names, semantic versions and checksums only, never a package's content (`../contracts/archeion.asyncapi.yaml`, `archeion.md`).

| Event | Payload | Consumers |
|---|---|---|
| `template.created` | `templateId`, `name`, `type` (`resource` or `files`), `createdBy`, `createdAt` | Mnemon |
| `template.updated` / `.archived` | `templateId`, `name` | Mnemon |
| `template-version.created` / `.updated` / `.published` | `templateId`, `templateVersionId`, `version` (semver), `sha256` (the package's) | Mnemon (later Hephaestus's scaffolds, Initium) |
| `template-version.deprecated` | `templateId`, `templateVersionId`, `version` | Mnemon |
| `starter-kit.*` and `starter-kit-version.*` | the same, with `starterKitId` and `starterKitVersionId` (no `type`) | Mnemon |
| `catalog-share.offered` / `.revoked` (the owner's), `.accepted` / `.declined` (the receiving organization's); the share is the aggregate | `shareId`, `kind`, `itemId`, `name`, `ownerOrganizationId`, `organizationId` (the receiving one), `status` | Mnemon; Kerykes (`.offered`: telling the receiving organization's owners and admins) |

Archeion consumes Polis's `membership.*` (access changes) only.

## Commands

**Built:** Hephaestus accepts `task.create` on `hephaestus.commands` (`../contracts/hephaestus.asyncapi.yaml`, the `receive` operation; Krepis's `EventsModule` `commands` option), with `task` (a `CreateTaskRequest`) or `template` (`templateId` plus a `CreateTaskFromTemplateRequest`) and `automationId`. Only platform services (`actor.sub_type: service`) may send it. Differences from the table below: `concurrencyKey` is `concurrency: { key, policy }` inside `task` or `template` (`tasks.md`, Concurrency; a skip is `task.create-rejected` with `TASK_CONCURRENCY_SKIPPED`), and no `automationId` on the task itself. `task.cancel` is built too: Hephaestus cancels the task (and its unfinished subtasks, as `POST …/cancel`) only for the service that requested it (`requestedBy` = `actor.sub`), in the envelope's organization and project, and logs and drops any other (an unknown task, another sender's, one that finished); Kriterion sends it for a cancelled evaluation's tasks. Kairos and Kriterion (an evaluation's tasks, `../kriterion/CLAUDE.md`) send it (`DomainEvents.send` in Krepis: an outbox row for `hephaestus.commands`, with the sending service as `actor`; `EventsModule`'s `send` option declares the receiver's exchange) with a run's ID as its `eventId`.

Ergon accepts `work-item.create` on `ergon.commands` (`../contracts/ergon.asyncapi.yaml`; `../ergon/CLAUDE.md`, Commands): `workItem`, checked against the HTTP API's `WorkItemRequest`, created by the same service as `POST …/work-items`, as the sending service (its source `automation` unless the request names one), only from platform services; the envelope's `projectId`, when set, must be the request's. It also accepts `work-item.transition` (`workItemId`, `action`, `reason`): an action of the lifecycle, as the sending service, without `If-Match`, work already where it leads unchanged, only the envelope's project's work. Kairos's workflows send both (`workflows.md`, Acting on work).

| Command | Receiver | Payload | Outcome events |
|---|---|---|---|
| `task.create` | Hephaestus (`hephaestus.commands`) | `projectId`, `agentId` or `templateId` + version, `inputs`, `automationId`, `concurrencyKey`; `eventId` is the idempotency key | `task.created` or `task.create-rejected` |
| `task.cancel` | Hephaestus (`hephaestus.commands`) | `taskId`, `reason` (for the logs); idempotent | `task.cancelled` (none for a command dropped) |
| `evaluation-comparison.create` | Kriterion (`kriterion.commands`) | a suite, the agent's baseline and candidate versions, the service account, repetitions, a cost limit, `heldOutTaskIds`; `eventId` is the idempotency key | `evaluation-comparison.started` or `.create-rejected` |
| `suite.create-from-tasks` | Kriterion (`kriterion.commands`) | `name`, `description`, `taskIds`, `exclude`; `eventId` is the idempotency key (kept on the suite) | `suite.created-from-tasks` or `.create-from-tasks-rejected` |
| `work-item.create` | Ergon (`ergon.commands`) | `workItem` (a `WorkItemRequest`), `automationId`; `eventId` is the idempotency key | `work-item.created` (with `idempotencyKey`) or `work-item.create-rejected` |
| `work-item.transition` | Ergon (`ergon.commands`) | `workItemId`, `action`, `reason`, `automationId`; `eventId` is the idempotency key | `work-item.transition-completed` or `work-item.transition-rejected` |

- The same application service handles a command and the matching HTTP endpoint, so both paths validate the same way (see `../CLAUDE.md`).
- A redelivered `task.create` with an `eventId` Hephaestus has seen returns the same outcome again (re-publishes `task.created` for the existing task) instead of creating a second task. Krepis's inbox hands commands to their handler every time for this (events it skips).
- A command that can never succeed gets `task.create-rejected` with the code the HTTP API would give (`VALIDATION_FAILED`, `AGENT_NOT_PUBLISHED`, `PROJECT_ARCHIVED`, `NOT_FOUND`, `FORBIDDEN`, …) and isn't retried; a failure that may pass (a dependency down) is retried and then dead-lettered like an event.

## Open questions

None at the moment. Notifications are consumed by Kerykes (see `notifications.md`).
