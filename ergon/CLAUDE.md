# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Ergon

Ergon is the Aether OS service for **work management and coordination**: one model for the work that humans, teams, AI agents and agent councils do together. *Ergon* is Greek for "work, deed, task": the thing done, as opposed to the one doing it.

Package: **`@aether-os/ergon`**.

Status: **built through roadmap step 10, with queues and templates**: work items with their lifecycle and activity, assignments (to persons, teams, agents and councils), dependencies with cycle detection and derived Blocked, comments, artifacts linked to work, executions (Hephaestus's tasks and Kairos's workflow runs), handoffs, Ergon's tools for agents (an MCP tool server) and the `work-item.create`, `work-item.transition` and `work-item.assign` commands, work queues and work templates, on port `3013` (What's built, below). This file is the agreed design for the rest. It says what Ergon owns, how it fits with the other services, and which rules its code must follow. Sections and lines marked **(Proposal)** are suggestions still to be decided. Everything else is a decision; change it on purpose, in this file, not by drifting in code.

Read the root `../CLAUDE.md` first. It describes the platform, the shared conventions (Krepis, contracts, events, identity) and how the workspace is built. This file adds only what is particular to Ergon.

## Aether OS, briefly

Aether OS combines two closely connected capabilities:

- **Agent factory:** define, configure, evaluate, deploy and operate AI agents and agent councils.
- **Organizational operating system:** model organizations, departments, teams, applications, knowledge, responsibilities, processes and work.

Humans, teams and agents work in the same environment: they share knowledge, follow the organization's processes and coordinate. The platform is made of independently deployable services. Each one owns its domain and its data, and they talk through explicit HTTP APIs and RabbitMQ events, never through each other's databases. Every package uses the `@aether-os/*` namespace.

## Mission

Ergon connects **what an organization intends** with **what actually gets done**. For any piece of work, it answers:

- What needs to be done, and why does this work exist?
- Who is responsible, and who else takes part?
- What is blocking it, and what depends on it?
- What has it produced, and what happened while it was being done?
- Does a person need to review it, approve it or take it over?
- What is its outcome now?

It is not just a task tracker. Human work management and agent work management are **one domain model**. A work item can be assigned to a user, a team, an agent or a council, and can move between them during its life. An agent may do the work, ask a person for help, delegate part of it to another agent, or submit its result for review. People can follow agent work, collaborate on it and take it over at any point.

## Where Ergon sits

```mermaid
flowchart LR
    Iris["Iris<br/>UI and control plane"]
    subgraph Ergon["Ergon: work management"]
        W["Work items, assignments,<br/>dependencies, activity,<br/>artifacts, executions, handoffs"]
    end
    Polis["Polis<br/>organizations, departments,<br/>teams, projects, memberships"]
    Pistis["Pistis<br/>identity, tokens"]
    Agora["Agora<br/>agents, councils"]
    Heph["Hephaestus<br/>agent runtime"]
    Kairos["Kairos<br/>automations, workflows"]
    Proxenos["Proxenos<br/>external systems<br/>(GitHub, GitLab, ...)"]
    Seshat["Seshat<br/>project knowledge<br/>and retrieval"]
    Loculus["Loculus<br/>files"]
    Themis["Themis<br/>policies (APS)"]
    Kerykes["Kerykes<br/>notifications"]
    Bus[("RabbitMQ")]

    Iris -->|HTTP| Ergon
    Kairos -->|create, assign, update work| Ergon
    Heph -->|execution results| Ergon
    Ergon -->|references| Polis
    Ergon -->|verifies tokens| Pistis
    Ergon -->|references| Agora
    Ergon -->|references executions| Heph
    Ergon -->|references automation runs| Kairos
    Ergon -->|external resources via| Proxenos
    Ergon -->|links knowledge| Seshat
    Ergon -->|file metadata, signed URLs| Loculus
    Ergon -->|asks| Themis
    Ergon -->|work events| Bus
    Bus --> Kerykes
```

Ergon is a first-class service of its own, not a module of Polis, Agora, Hephaestus or Kairos.

## Service ownership boundaries

| Service | Owns | Ergon's relationship to it |
|---|---|---|
| **Polis** | Organizations, departments, teams, memberships, projects, the organizational hierarchy | Ergon references them by ID. It never stores or manages hierarchy. |
| **Pistis** | Human identity, authentication, OIDC and OAuth, JWT and JWKS (and service accounts and tokens for agents) | Ergon verifies Pistis tokens (through Krepis) and references users by their Pistis `sub`. It has no identity system of its own. |
| **Agora** | Agent definitions, configuration, capabilities, versions, templates, and agent councils | Ergon references agents and councils, and their versions where that matters. It holds no agent configuration. |
| **Hephaestus** | The agent runtime: executing agents, runtime state, the execution lifecycle | Ergon coordinates work given to agents. It holds a **reference and projection** of an execution. Hephaestus stays the source of truth for execution state. |
| **Kairos** | Automations and workflow orchestration: automation and workflow definitions and versions, event-driven and scheduled automations, workflow execution, branching, retries, waits, long-running processes, approval steps inside workflows | Kairos creates, assigns and updates work through Ergon's API and can start agents through Hephaestus. Ergon holds a **reference** to an automation or workflow run. |
| **Proxenos** | Connections to external systems: the GitHub App and other providers' connections, OAuth, third-party APIs and adapters, integration credentials, verified webhooks turned into events | Ergon reaches GitHub, GitLab and others only through it, and keeps the link between an external resource and the work. |
| **Seshat** | Project knowledge: documents, decisions, facts, conventions and lessons, with their lifecycle (proposed → accepted → superseded), versions, and their retrieval (hybrid search, including vectors) | Ergon links work to knowledge items and can make work content available for indexing. A document produced during work does **not** automatically become accepted knowledge. |
| **Loculus** | File and object storage | Loculus stores the bytes. Ergon owns the metadata of work artifacts and their relationships to work. |
| **Themis** | Policies: versioned Rego policy sets per organization and project, served to OPA and enforced with the Agent Policy Specification (APS) | Ergon respects its decisions. An assignment never grants access to anything. |
| **Kerykes** | Notifications and inboxes (in Iris, email, later Slack and Teams) | Ergon emits work events; Kerykes decides whom to tell and delivers. |
| **Iris** | The unified UI and control plane | Iris presents Ergon through Ergon's API. Ergon has no end-user application. |
| **Krepis** and **contracts** | `@aether-os/krepis`: the shared NestJS foundation (tokens and permissions, events and the outbox, transactions, pagination, HTTP conventions, telemetry). `@aether-os/contracts`: every service's OpenAPI and AsyncAPI specs | Ergon is built on Krepis and publishes its specs in contracts. Agents reach Ergon through tools on MCP tool servers (`../hephaestus/CLAUDE.md`, Tool servers), as they reach Seshat's knowledge. |

### Current state of the platform

What Ergon's design relies on that isn't built yet. **Don't build these inside Ergon:** they belong to the owners above.

| Capability | Owner | Today |
|---|---|---|
| Departments and teams | Polis | Polis has departments, persons and teams. Ergon assigns work to a team by asking Polis for it (no copy), and ends its assignments on `team.archived`. |
| Workflow orchestration | Kairos | Kairos runs **automations**: a trigger (a GitHub issue event, with filters) fires a `task.create` command at Hephaestus and follows its run (`../docs/automations.md`). Schedules are built, and workflows (`../docs/workflows.md`) with task, wait, event, approval, branch and end steps, and work steps that create, move and assign Ergon's work items through its commands (built). |
| Policy enforcement | Themis | **Planned, not built.** APS enforcement is to live in Hephaestus, with OPA pulling Themis's bundles. |
| Other providers (GitLab, Slack, Jira, …) | Proxenos | Only the GitHub App so far. |
| **Work units for agents** | Ergon's work items, with Hephaestus as runtime only | **Hephaestus owns tasks** (`../docs/tasks.md`): tasks and subtasks, `dependsOn`, the task lifecycle, artifacts (including `pull_request`), reviews, task templates, acceptance criteria and verification, executions. How the two relate is decided, below. |

**Ergon and Hephaestus's tasks (decided).** Hephaestus models agent work as *tasks*: they run as service accounts with a pinned agent version, have acceptance criteria and verification, and produce artifacts and reviews. The two fit together like this:

- **An Ergon work item is the organizational unit of work.** It is assignable to anyone and tracked for the organization.
- **A Hephaestus task is the runtime unit:** one agent doing a work item, or part of one, with its pinned version, sandbox, verification and run artifacts.
- **Ergon references tasks and executions and their artifacts, without copying them.** `WorkExecution` references a Hephaestus task and its executions; Hephaestus's artifacts surface in Ergon as `WorkArtifact` relationships.
- **Run-level reviews and verification stay in Hephaestus.** Ergon doesn't reimplement them; it records only the work item's outcome (its transitions, and later its handoffs).

The same decision is written into `../docs/tasks.md` (Decisions) and `../hephaestus/CLAUDE.md` (Overview).

## What Ergon owns

- **Work items**, their lifecycle, and their hierarchy (parent and child work).
- **Responsibility and participation:** who is responsible, who contributes, reviews or observes.
- **Dependencies** between work items.
- **The work record:** activity, comments, and the outcome.
- **Artifact relationships:** which inputs, outputs, references, evidence and deliverables belong to which work, with metadata. The content stays with its owner.
- **Execution references:** which executions (by people, agents or workflows) were attempts at which work, with a projection of their state.
- **Handoffs:** requests to transfer responsibility, and their outcome.
- **Queues** and **templates** of work.

## Domain model

These are starting points for the model, not a list of features to build at once. The build order is in the Roadmap.

```mermaid
erDiagram
    WORK_ITEM ||--o{ WORK_ITEM : "parent of"
    WORK_ITEM ||--o{ WORK_ASSIGNMENT : has
    WORK_ITEM ||--o{ WORK_DEPENDENCY : "from / to"
    WORK_ITEM ||--o{ WORK_ACTIVITY : records
    WORK_ITEM ||--o{ WORK_COMMENT : has
    WORK_ITEM ||--o{ WORK_ARTIFACT_LINK : has
    WORK_ARTIFACT ||--o{ WORK_ARTIFACT_LINK : "linked by"
    WORK_ITEM ||--o{ WORK_EXECUTION : "attempted by"
    WORK_ITEM ||--o{ WORK_HANDOFF : has

    WORK_ITEM }o--|| ORGANIZATION : "scoped to (Polis)"
    WORK_ITEM }o--o| PROJECT : "optionally in (Polis)"
    WORK_ASSIGNMENT }o--|| ASSIGNEE : "user, team, agent or council"
    WORK_EXECUTION }o--o| AGENT_EXECUTION : "references (Hephaestus)"
    WORK_EXECUTION }o--o| WORKFLOW_RUN : "references (Kairos)"
    WORK_ARTIFACT }o--o| FILE : "bytes in (Loculus)"
    WORK_ARTIFACT }o--o| EXTERNAL_RESOURCE : "e.g. pull request (via Proxenos)"
    WORK_ARTIFACT }o--o| KNOWLEDGE_ITEM : "knowledge (Seshat)"
```

Every entity carries `organizationId`, and every query is scoped to it (Security and multi-tenancy).

### WorkItem

The central entity: one unit of work.

- **Attributes:** `id`, `organizationId`, optional `projectId`, `title`, `description`, `type`, `status`, `priority`, `createdBy` (a principal reference), `parentId`, `dueAt`, `startedAt`, `completedAt`, `source` (how it came to exist: a person, an agent, a workflow, an external event such as a GitHub issue, with its reference), `metadata`, and `version` (concurrency control and events' `aggregateVersion`).
- **No project needed.** A work item can exist outside any project, for example a department's or team's work.
- **Types:** `task`, `bug`, `feature`, `incident`, `research`, `improvement`, `review`, `initiative`. A fixed enum to start (built), configurable per organization later.
- **Hierarchy:** a child is a work item with a `parentId`, the same entity. Hierarchy (what it's part of) is independent of dependencies (what must happen first).
- **Fields:** align with the fields Hephaestus tasks already use (`requirements`, `expectedOutcome`, `acceptanceCriteria`, `context`, `constraints`, `deliverables`, `../docs/tasks.md` Task fields), so a work item handed to an agent becomes a task brief without translation. Built: `requirements`, `expectedOutcome`, `constraints`, `acceptanceCriteria`; `context` and `deliverables` come with artifacts. An acceptance criterion may carry a `check` (built): a command Hephaestus runs before an agent's task can succeed, in its sandbox and repository; without one the reviewer decides.

### WorkAssignment

Who is responsible for the work, and who takes part.

- **Assignee:** `{ kind: person | team | agent | council, id }` (built), plus the agent's version when the assignment is pinned to one (agents only). A person is Polis's (the people of an organization, linked to a Pistis user once they sign up), not a Pistis user, so work can be assigned to someone who hasn't signed up yet.
- **Only known assignees (decided):** Ergon keeps local copies of Polis's persons (`person.created`, `.updated`, `.deleted`) and Agora's agents and councils (`agent.created`, `.archived`, `council.created`, `.archived`), version-guarded, asks Polis for a team when it's assigned (Polis's team events carry only IDs; a copy would only repeat Polis), and assigns only to an active one of the organization (`UNKNOWN_ASSIGNEE`, `TEAM_ARCHIVED`, `AGENT_ARCHIVED`, `COUNCIL_ARCHIVED`). Deleting the person, or archiving the team, agent or council, ends their active assignments, as Ergon's own work (no actor).
- **A team or a council is assigned, not expanded (decided):** assigning one records that it's responsible or takes part, as a group; its people or members aren't assigned one by one, and nothing is started. Kairos starts only an agent made responsible; a council's work through a council session, and telling a team's people (Kerykes), are still to come.
- **Roles:** `responsible`, `contributor`, `reviewer`, `observer`.
- **Accountability is separate from participation.** A work item has **at most one `responsible` assignment** at a time (none while unassigned), and any number of the others.
- **History:** reassignment ends the old assignment and starts a new one (with `assignedBy`, `reason`, timestamps). It never overwrites, so the activity shows who held the work and when.
- **An assignment grants no access** to anything (Security and multi-tenancy).

### WorkDependency

A relationship between two work items in the same organization.

- **Kinds:** `blocks` (stored once; "blocked by" is the same edge read from the other side) and `relates_to`.
- **No cycles:** a `blocks` edge that would create a cycle is refused when it is created.
- **Across projects:** allowed within one organization, with `work:write` on both sides. That is unlike Hephaestus's `dependsOn`, which stays inside one task tree.

### WorkActivity

An append-only, chronological record of what happened to a work item. Examples:

- created; status changed (from → to, by whom, why);
- assignment changed;
- comment added;
- dependency added or removed;
- artifact linked;
- execution started or finished;
- handoff requested or resolved;
- completed.

Each entry has the actor (a person, an agent or a service) and the time, and is written in the same transaction as the change. It records the work's history for people. It is not the event bus, although most entries correspond to a published event.

### WorkComment

Discussion on a work item, by people and agents alike (built). The author is a principal reference, with an agent's version when an agent wrote it.

- **Who (decided):** anyone with the work item's write permission comments, on work of any status. Only the author edits a comment; the author, or the organization's owners and admins (`org:manage`), delete one.
- **Earlier text (decided):** an edit keeps the text it replaces as a revision of the comment (`GET …/comments/{id}/revisions`), not in the activity: the activity records that a comment was added, edited or deleted (`commentId`), never its text, and neither do the events. Deleting a comment erases its text and its revisions and leaves a tombstone (who deleted it, when), so the discussion's order still makes sense and nothing written stays behind.

### WorkExecution

A record that something attempted the work.

- **Who executes:** `agent` (built) or `workflow` (built); `human` later (Proposal: a person's own attempt, with no external reference).
- **For an agent:** the Hephaestus task or execution ID. **For an automation or workflow:** the Kairos run ID. **For a person:** no external reference.
- **Projected state:** `status`, timestamps and a summary, updated from the owner's events. **The owner stays authoritative**; Ergon never drives an execution.
- **Many per work item:** retries, handoffs, several agents in turn.
- **Success doesn't complete the work.** A successful execution means the attempt finished. Whether the work item is `done` depends on its outcome: review, validation or more work may still be needed. Completing a work item is a separate, explicit transition.

### WorkHandoff

A request to move responsibility, and how it was resolved. Examples:

- an agent asks a person for review;
- a person delegates to an agent;
- an agent delegates part of the work to another agent (usually as a child work item);
- an agent asks for help;
- a person takes over an agent's failed work.

It has `from`, `to` (an assignee, or "any reviewer in team X"), `kind` (`review`, `delegation`, `assistance`, `takeover`), `reason`, `status` (`requested`, `accepted`, `declined`, `cancelled`) and the resulting assignment change.

- **What accepting does (decided):** it assigns the one it's addressed to: `responsible` for a `delegation` or a `takeover` (ending the current responsible one's assignment), `reviewer` for a `review`, `contributor` for `assistance`; one who already holds that role keeps it. `from` is who was responsible when it was asked. The addressee is any assignee (person, team, agent, council), checked as for assignments; "any reviewer in team X" is a team.
- **No status moves (decided):** a handoff never changes the work's status; a review handoff makes a reviewer, and submitting the work for review stays an explicit transition.
- **One at a time (decided):** one `requested` handoff per work item (`HANDOFF_PENDING`); a decided one can't be decided again (`HANDOFF_RESOLVED`); none on closed work (`WORK_ITEM_CLOSED`), though a waiting one can still be declined or cancelled.
- **Who decides (decided):** anyone who may change the work accepts, declines or cancels, and is recorded as having decided (the activity and `resolvedBy`). Only the addressee deciding (a person's own user, an agent's task, a team's people) **(Proposal)**, later.
- **Takeover (decided):** a person taking work over themselves (a `takeover` to the caller's own person, linked to their Pistis user) is accepted at once. Cancelling the agent's running task on a takeover is still to come **(Proposal:** Kairos, which started the task, cancels it with Hephaestus's `task.cancel` on `work-handoff.resolved` for a takeover**)**.

### WorkArtifact

An input, output or reference belonging to work: documents, reports, designs, architecture diagrams, source changes, **pull requests**, commits, branches, releases, issues, test results, builds, deployments, datasets, meeting summaries, screenshots, recordings.

- **Artifact and link are separate entities.** A `WorkArtifact` describes the thing: `kind`, `title`, and where it lives (a Loculus file ID; an external resource through Proxenos, such as provider, repository and number; a Seshat knowledge item ID; a Hephaestus artifact ID). A `WorkArtifactLink` ties it to a work item with a role: `input`, `output`, `reference`, `evidence` or `deliverable`. One artifact can belong to several work items. The work item has no single artifact field.
- **Content stays with its owner.** Loculus stores the bytes, and Ergon stores the file ID, never a signed URL (`../CLAUDE.md`, Design rule). GitHub or GitLab is the source of truth for a pull request; Ergon keeps the link and a synchronized projection (state, title, URL), updated from Proxenos's events. Seshat owns the lifecycle of project knowledge; linking a document to work, or producing one during work, doesn't make it accepted knowledge (an agent's proposal still waits for a person, `../docs/knowledge.md`).
- **Kinds (decided):** `file` (a Loculus file ID), `pull_request` (a GitHub repository `owner/name` and number), `knowledge_item` (Seshat's ID), `task_artifact` (a Hephaestus artifact and its task) and `link` (an `https` URL). Each kind takes exactly its own fields (`400` for a missing or an unexpected one).
- **One artifact per thing (decided):** an artifact is identified within the organization by where it lives (a file, a repository's pull request ignoring case, a knowledge item, a Hephaestus artifact, a URL), so linking the same pull request to two work items shares one artifact; it's forgotten when its last link goes. A work item links one artifact once per role (`ARTIFACT_ALREADY_LINKED`) and has at most 200 links (`ARTIFACT_LIMIT`).
- **Who (decided):** anyone with the work item's write permission links and unlinks, on work of any status. Ergon checks nothing about the content (whether the file or pull request exists, or the caller may read it): the owner checks that when it's read.
- **Linked by Ergon itself (decided):** a task's primary artifact (Hephaestus's `artifact.created` with `primary`) is linked as an `output` of the work item the task is for (its execution), with no actor. Its state follows `artifact.status-changed`, a pull request's (whoever linked it) Proxenos's `git.pull-request.updated` (with its URL), each in the owner's event order.

### WorkQueue

A named view of the work waiting for someone, such as "triage for team X" or "needs review by team Y" (decided, built).

- **A filter, not a list (decided):** a queue holds no work items. It is a filter over the work of one scope, a project or the organization's work outside any project: statuses (the open ones, `backlog` to `in_review`, unless given), types, priorities, the owning department and team, who is responsible (`none` for unassigned work, or a person, team, agent or council) and who reviews it. Its work (`GET …/work-queues/{id}/items`) is what matches now, oldest first.
- **An owner (decided):** a person or a team, checked like an assignee, who looks after the queue. It's recorded only; telling them when work arrives is Kerykes's, later.
- **Names and limits (decided):** a name is unique in its scope (`WORK_QUEUE_EXISTS`), at most 100 queues per scope (`WORK_QUEUE_LIMIT`). Reading a queue and its work needs the scope's read permission, managing one its write permission, as for the work itself. Changing it takes `If-Match`; deleting it forgets only the filter.
- **(Proposal)** ordering a queue by priority and due date, and leaving out blocked work, once someone asks; taking the next item from a queue ("pull"), which needs claiming rules.

### WorkTemplate

A reusable definition of a kind of work (decided, built): its type, title, description, priority, `needsReview`, the brief (requirements, expected outcome, constraints, acceptance criteria), who is responsible by default, and its parts (at most 50, each with the same fields and its own responsible one).

- **Scope (decided):** the organization's (any member reads and uses them, `org:work:write` manages them) or a project's (that project's `work:*`). A name is unique in its scope (`WORK_TEMPLATE_EXISTS`). A template is changed in place (`If-Match`, its `version` counts changes) and archived, not deleted; an archived one makes no work (`WORK_TEMPLATE_ARCHIVED`).
- **Making work from it (decided):** `POST …/work-templates/{id}/work-items` makes a work item and its parts in one transaction, with the caller's permissions, as `POST …/work-items` would: the request names the project (a project template's own by default, and only there), a parent, and may override the title, description, priority, status, due date, department and team. The default responsible ones are assigned as any assignment (so an agent made responsible starts through Kairos); one that's gone (an archived agent) refuses the whole thing. Each item records the template and the version it came from (`templateId`, `templateVersion`).
- **Not Hephaestus's task templates (decided):** a work template describes the organization's work; Hephaestus's task templates describe a run (its acceptance criteria and verification). **(Proposal)** a work template naming a task template, for Kairos to pass on when it starts the agent.

## Tools for agents

Ergon is an MCP tool server (decided, built), so an agent working on work can read and change it as people do in Iris, the way Seshat's knowledge reaches agents:

- **Where:** `POST /v1/mcp` (Streamable HTTP, stateless, JSON answers; `GET` and `DELETE` are `405`). The caller's token is an organization's (`org:read`); a token without an organization is `403`.
- **Registering it:** an organization's tool server in Hephaestus (`../hephaestus/CLAUDE.md`, Tool servers) with the URL `<ERGON_URL>/v1/mcp` and authentication `task-token`, Ergon's origin in Hephaestus's `TOOL_SERVER_TRUSTED_ORIGINS`; agent versions then choose it like any tool server (`ergon_<tool>`).
- **As the caller:** every tool calls the service the HTTP API calls, with the caller's own token (a task token: the agent's service account, limited to its project; a session token reads only), so every permission and rule is the API's, and the actor recorded is the agent (its service account, agent, version and task).
- **The tools:** `get_work_item`, `list_work_items` (a project's, or a parent's parts in its project, by status, at most 50), `create_work_item` (a `WorkItemRequest`), `transition_work_item`, `list_comments`, `add_comment`, `link_artifact` and `request_handoff` (asking a person for review, help or to take over). No tool assigns work or decides handoffs: those stay with people (and Kairos).
- **Refusals** are the tool's error, `CODE: what it says` (a validation's pointers and details), never internals.

## Work lifecycle

Statuses: `backlog`, `todo`, `in_progress`, `in_review`, `done`, `cancelled`.

**Blocked is derived, not set (decided).** A work item is *blocked* while any item that `blocks` it is neither `done` nor `cancelled` (cancelled work will never be done, so it stops blocking). Ergon computes that from the dependencies and shows it next to the status (`blocked` on every work item), rather than as a status people must keep in step. There is no `work-item.blocked` event: consumers follow the blockers' `work-item.status-changed` and `work-dependency.*`. Blocked doesn't stop a transition; it's information. Blockers that aren't other work items get a reason later.

```mermaid
stateDiagram-v2
    [*] --> backlog
    [*] --> todo
    backlog --> todo
    todo --> backlog
    todo --> in_progress : start
    in_progress --> todo : stop
    in_progress --> in_review : submit for review
    in_review --> in_progress : changes requested
    in_progress --> done : complete (no review needed)
    in_review --> done : approved
    backlog --> cancelled
    todo --> cancelled
    in_progress --> cancelled
    in_review --> cancelled
    done --> in_progress : reopen
    cancelled --> todo : reopen
```

- **Explicit transitions:** the allowed (status, action) pairs are a pure table in the domain, tested exhaustively. Anything else is refused with a domain error, as Hephaestus does with `task-transitions.ts`. Every transition writes WorkActivity and publishes its event.
- **Review before done:** whether a work item needs review before `done` is a property of the item (set from its type, its template or the person creating it). A work item that needs review can only reach `done` through `in_review`.
- **Children:** a child is in its parent's project, and a parent can't reach `done` while a child is neither `done` nor `cancelled` (`CHILDREN_OPEN`); this isn't derived automatically. No children under closed work.
- **No workflow engine in Ergon.** The lifecycle is fixed and small. Configurable processes (approval chains, branching, waits, schedules) are Kairos's (its workflows, `../docs/workflows.md`; steps that drive Ergon's transitions through its API still to come).

## Humans and agents working together

People and agents act on the same work items through the same API, under the same rules. Agents never touch Ergon's database; they use Ergon's API, or the tools that wrap it (an MCP tool server).

```mermaid
sequenceDiagram
    actor User
    participant Iris
    participant Ergon
    participant Kairos
    participant Hephaestus
    participant Agent as Agent (running in Hephaestus)

    User->>Iris: create work item, assign to an agent
    Iris->>Ergon: POST work item, POST assignment (agent from Agora)
    Ergon-->>Kairos: work-item.assigned (event)
    Kairos->>Hephaestus: start the agent on the work (or Ergon's own trigger, see below)
    Hephaestus-->>Ergon: execution started (event)
    Ergon->>Ergon: WorkExecution (agent, Hephaestus reference), status in_progress
    Agent->>Ergon: child items, comments, artifacts (API / tools)
    Hephaestus-->>Ergon: execution completed (event, with its artifacts)
    Ergon->>Ergon: execution projected; outcome linked as artifacts
    Agent->>Ergon: request handoff (review)
    Ergon-->>User: work-handoff.requested (delivered by Kerykes)
    User->>Iris: approve, request changes, or take over
    Iris->>Ergon: resolve handoff / transition
```

- **Who starts the agent (decided, built).** Assigning work to an agent records responsibility; it doesn't run the agent by itself. An automation in Kairos (`ergon.work-assigned`, `../docs/automations.md`) reacts to the assignment (`work-assignment.changed`) and starts it, as Kairos already starts tasks from GitHub issues: the task is the work item's brief, with its work context (`workContext`: work item, organization, agent, department, team), which the agent sees in its prompt and its tools in their request context. Ergon never calls Hephaestus and never orchestrates, not even for "assign and run".
- **The agent's identity.** In Hephaestus, agents run as **service accounts** with task tokens (`../docs/identity.md`). When an agent calls Ergon, the token says which service account, task, agent and version it is. Ergon records that as the actor, and checks the call against the work item and policy, not against the assignment alone.
- **Councils.** A council is assigned like an agent (built: the assignment). Starting its session on assigned work is still to come. In Hephaestus a council works through a council session (`../docs/councils.md`), and its delegated work becomes work items (and tasks) for its members. A child item's assignment records it was assigned by the council's facilitator.
- **Taking over.** A person can take over an agent's work item at any time (a `takeover` handoff). The agent's running execution is cancelled through Hephaestus, not by Ergon changing execution state.

## Events and integration contracts

Ergon follows the platform's messaging conventions (`../docs/events.md`), through Krepis's `EventsModule`:

- **Transactional outbox:** an event is written in the same transaction as the change, and a relay publishes it.
- **Exchange:** a topic exchange `ergon.events`, with the event type as routing key.
- **Delivery:** at least once. Consumers deduplicate on `eventId`.
- **Envelope:** Krepis's `DomainEvent`, with `eventId`, `eventType`, `aggregateId`, `aggregateVersion`, `occurredAt`, `organizationId`, `projectId` and `actor`. Correlation and causation identifiers come from trace context (`traceparent` in the AMQP headers); add explicit `correlationId` / `causationId` to the envelope only if traces prove insufficient, in Krepis for every service.
- **Contract:** the AsyncAPI spec `../contracts/ergon.asyncapi.yaml`, with types generated from it.

**Event names (decided).** The platform convention: `<aggregate>.<past-tense or state>` with hyphens inside words, such as `task.status-changed` and `skill-version.published`. Published so far (`../contracts/ergon.asyncapi.yaml`):

- `work-item.created`, `.updated`, `.status-changed` (done and cancelled are status changes, not events of their own);
- `work-assignment.changed` (started or ended; a reassignment is one of each);
- `work-dependency.created`, `.removed`;
- `work-comment.created`, `.updated`, `.deleted` (never the text);
- `work-artifact.linked`, `.unlinked`;
- `work-handoff.requested`, `.resolved` (a takeover by the caller is both at once);
- `work-execution.started`, `.completed`;
- `work-queue.created`, `.updated`, `.deleted`;
- `work-template.created`, `.updated`, `.archived`.

Blocked is derived and has no event.

**Commands (decided, built).** Ergon accepts `work-item.create`, `work-item.transition` and `work-item.assign` on its own direct exchange `ergon.commands` (Krepis's `EventsModule` `commands`), so a platform service such as Kairos can create work while Ergon is down, like Hephaestus's `task.create` (`../docs/events.md`, Commands):

- The payload is `workItem`, a `WorkItemRequest` checked against the HTTP API's own schema, and `automationId` (echoed in a rejection). Only platform services (`actor.sub_type: service`) send it.
- It goes through `WorkItemsService.create`, like `POST …/work-items`, as the sending service: its `sub` is `createdBy`, the source is `automation` unless the request names one, and its permission isn't checked (the broker is the trust boundary), but everything else is: the organization and project accepting writes, the department and team, the parent (in the organization, not closed, its project).
- The command's `eventId` is the idempotency key, kept on the work item (`creation_key`, unique per organization): a resent command makes nothing new and publishes `work-item.created` again (as the work item is now), with `idempotencyKey`.
- A command that can never succeed gets `work-item.create-rejected` (`idempotencyKey`, `automationId`, the code the HTTP API would give), in a savepoint so nothing is left behind; one that may pass (Polis down) throws and is retried. Without an organization it's logged and dropped.
- **`work-item.transition`** (`workItemId`, `action`, `reason`, `automationId`) goes through `WorkItemsService.transitionByCommand`: the lifecycle's rules as `POST …/transition` has them (review required, open children, the organization and project accepting writes), as the sending service, without `If-Match` (the action applies to the work item as it is). Work already where the action leads changes nothing. The answer is `work-item.transition-completed` (`idempotencyKey`, `workItemId`, `action`, `from`, `to`, `changed`; a change also publishes `work-item.status-changed`) or `work-item.transition-rejected` (`idempotencyKey`, `workItemId`, the code), in a savepoint like a create's. A command whose envelope names a project moves only that project's work (another's is `NOT_FOUND`). Redelivery is the inbox's to deduplicate (no key kept on the work item).
- **`work-item.assign`** (`workItemId`, `assignee` `{ kind, id, versionId? }`, `role`, `reason`, `automationId`) goes through `WorkAssignmentsService.assignByCommand`: as `POST …/assignments` assigns (a known, active assignee of the organization, a version only for an agent, not on closed work, the organization and project accepting writes, a new `responsible` one ending the current one), as the sending service. An assignee already holding the role keeps it: the answer says `changed: false`, never `ALREADY_ASSIGNED`. The answer is `work-item.assign-completed` (`idempotencyKey`, `workItemId`, `assignmentId`, `assignee`, `role`, `changed`) or `work-item.assign-rejected` (`idempotencyKey`, `workItemId`, the code), in a savepoint; a command whose envelope names a project assigns only that project's work. The `work-assignment.changed` it publishes carries the command's `eventId` as `commandId`, so Kairos doesn't start the automation whose workflow sent it again.
- Kairos sends all three from its workflows' work steps (`../docs/workflows.md`, Acting on work).

**Not everything needs an event.** Reads and operations that need an immediate answer (creating a work item from Iris, checking a dependency) are synchronous HTTP calls. Events announce what changed, for whoever cares.

| With | Direction | How |
|---|---|---|
| Polis | in | `person.*` (built: the persons work is assigned to) and `team.archived` (built: ends a team's assignments); later organization suspended and project archived. Tenancy is asked of its API on writes for now (`libs/tenancy`) |
| Pistis | in | Tokens verified with Krepis's `AuthModule` (JWKS); users referenced by `sub` |
| Agora | in | `agent.created`, `agent.archived`, `council.created`, `council.archived` (built: the agents and councils work is assigned to) |
| Hephaestus | in and out | Out: references to tasks and executions. In: its `task.*` events update `WorkExecution` projections (built), `artifact.created` links a task's primary artifact and `artifact.status-changed` keeps its state (built) |
| Kairos | in | Calls Ergon's API, or sends commands, to create and update work. `workflow-run.started` with a `workItemId` and `workflow-run.ended` make and end an execution of that work (built) |
| Proxenos | in | `git.pull-request.updated` keeps a linked pull request's state and URL (built); later issues and pushes |
| Kerykes | out | Consumes Ergon's events: built, `work-assignment.changed` (the person assigned) and `work-item.status-changed` to `in_review` (who reviews it, read from `GET …/assignments`); later handoffs |
| Seshat | out (Proposal) | Work content offered for indexing, by event |
| Loculus | out | Signed URLs for artifact files; Ergon keeps file IDs |
| Iris | in | Ergon's HTTP API (the OpenAPI spec `../contracts/ergon.openapi.yaml`) |

## Security and multi-tenancy

- **Everything is organization-scoped.** Every entity has `organizationId`. Every lookup filters on the token's organization, and another organization's resource is a 404, never a 403 (`../docs/identity.md`).
- **Tokens, permissions and tenancy through Krepis.** That covers `AuthGuard`, `@RequirePermission`, `AccessControl` and the one role → permission table. Ergon adds its permissions to that table (`work:read`, `work:write`, `org:work:read`, `org:work:write` so far; perhaps `work:review` with handoffs) rather than inventing its own role model.
- **Who may see and change a work item:** project permissions for work in a project (`work:read`, `work:write`); organization permissions for work outside one (`org:work:read`, `org:work:write`; later team and department ones); built. Assignment-based rights only where that is explicitly decided **(Proposal)**: an assignee may comment on and transition the work assigned to them, nothing wider.
- **Agents** act with their task tokens (service accounts, limited to one project) or session tokens (a person's, read-only); Ergon checks them like any principal. Policy decisions on agent actions come from Themis (APS) and fail closed.
- **An assignment is not an access grant.** Being assigned a work item doesn't give access to its repository, documents, applications, files or external systems. Each of those is decided by the service that owns it, with the caller's own token. Ergon never hands out credentials and never proxies content it doesn't own.
- **Artifacts:** Ergon shows what an artifact is (its metadata) only to those who may see the work item. Reading the content (a Loculus file, a pull request, a document) is checked by its owner.
- **Auditability:** every change records its actor in WorkActivity and in its event, and no secret or token is ever stored in a work item, comment or artifact.

## Architectural principles and development guidelines

### Decided

- **An independent service, `@aether-os/ergon`**, in this monorepo next to the others (`../pnpm-workspace.yaml` lists it once it is created), deployable on its own, with its own Postgres database and migrations.
- **Same stack and conventions as the other services** (`../docs/engineering.md`, `../docs/api.md`). That means NestJS (ESM, TypeScript), TypeORM on Postgres with migrations, `typeorm-transactional`, Zod DTOs and HTTP clients generated from the OpenAPI spec with `@hey-api/openapi-ts`, RabbitMQ through Krepis's messaging module, OpenTelemetry and Winston logging through Krepis, health checks, and tests against Postgres and RabbitMQ in containers (Testcontainers).
- **API rules:** only `GET`, `POST`, `PUT` and `DELETE` (state changes such as `start` or `complete` are `POST` actions), `/v1` paths, UUIDs (v7), RFC 9457 problem details, cursor pagination.
- **Spec-first:** the OpenAPI and AsyncAPI specs in `../contracts` are written before the code and are the contract that Iris, Kairos, tools and agents use.
- **Layers kept apart: domain, application, infrastructure, transport.** The domain (work items, the transition table, dependency rules, cycle detection) is plain TypeScript, with no Nest, TypeORM or broker in it, and is unit-tested on its own. Other services and external systems sit behind injected interfaces (ports), with their HTTP clients generated from those services' specs.
- **Within the platform's structure.** The platform's `controller → service → repository` rule with mappers applies at the application and infrastructure layers (at most 7 injected dependencies per class, services injecting services, never another module's repository). The pure domain sits beneath it.
- **References, not copies.** Entities owned elsewhere are referenced by stable ID. A local copy exists only where Ergon needs it for its own rules (organization and project status, agent existence), is kept from the owner's events, and is version-guarded, like Hephaestus's copies.
- **No database across service boundaries,** in either direction.
- **Humans and agents are both first-class** in every API: an actor is a principal (user, service account, service), never assumed to be a person.
- **Explicit domain concepts** over generic "entity" or "relation" tables. Keep the first implementation small, with no abstractions that a second use hasn't asked for.
- **Auditable and organization-scoped,** everywhere.

- **Libraries under `libs/`** (`core`, `tenancy`, `work-items`), as in the other services, with the pure domain in each library's `domain/` folder.


## Roadmap

The first implementation lays the foundation of work management, in this order:

1. **WorkItem and its lifecycle:** the entity, types, the transition table, the API, WorkActivity for transitions. Decide on derived Blocked first.
2. **WorkAssignment:** persons and agents first, then teams (asked of Polis) and councils (copied from Agora's events).
3. **WorkDependency:** `blocks` and `relates_to`, cycle detection.
4. **WorkComment and WorkActivity** (built).
5. **WorkArtifact and links:** Loculus files and external resources first (built).
6. **WorkExecution references:** Hephaestus and Kairos projections from their events (built).
7. **WorkHandoff:** after the Ergon ↔ Hephaestus decision on reviews (built).
8. **Integration contracts:** Polis, Pistis, Agora, Hephaestus, Kairos, Proxenos.
9. **Event contracts and the outbox:** the AsyncAPI spec comes with step 1. Every later step adds its events there.
10. **Tool contracts for agents** (built: Tools for agents, below, and the `work-item.create` and `work-item.transition` commands).

Then queues and templates (built). Later: scheduling and planning (estimates, cycles, roadmaps), configurable types.

Steps 1 to 7 and 10 are built (What's built, below), with the AsyncAPI spec's events (step 9); step 8's contracts are those of the steps so far.

## What's built

The first slice, on port `3013` with its own database `ergon`:

- **Work items** (`libs/work-items`): `POST`/`GET …/work-items` (a project's with `projectId`, otherwise the organization's work outside any project), `GET`/`PUT …/work-items/{id}` (the full content; `If-Match` with the `version`, `412` on a stale one), `POST …/transitions` with an action (`plan`, `defer`, `start`, `stop`, `submit`, `request_changes`, `approve`, `complete`, `cancel`, `reopen`; the pure table in `domain/lifecycle.ts`, tested exhaustively). Fields: type, title, description, priority, `needsReview`, the brief Hephaestus's tasks use (`requirements`, `expectedOutcome`, `constraints`, `acceptanceCriteria`, as key and description), `dueAt`, `source` (person, agent, automation or external, with a reference), and the derived `blocked` and `responsible`. Deliverables and pinned context come with artifacts.
- **Owners:** optional `departmentId` and `teamId` on a work item (the department and team that own the work, set by the UI, e.g. the project's department), checked against Polis when given or changed (an active one of the organization, else `400`; one archived since may stay), in its events' snapshot, and passed by Kairos into the task's work context. `GET …/work-items/{id}/assignments` also takes platform services' tokens (`platform:read`, work in a project only): Kerykes reads who reviews it. Kairos reads the work it starts an agent on as the automation (an automation token from Pistis: its service account with `act` Kairos, `../docs/identity.md` Delegation), so `GET …/work-items/{id}` takes no platform token.
- **Activity:** `GET …/work-items/{id}/activity`, oldest first: created, updated (the changed fields), status changed (from, to, action, reason), assignment started and ended, dependency added and removed, each with its actor, written in the transaction of the change.
- **Assignments:** `POST`/`GET …/work-items/{id}/assignments` and `POST …/{assignmentId}/end`: persons and teams (Polis's IDs), agents (Agora's IDs, optionally a version; a version on any other kind is `400`) and councils (Agora's IDs), only ones the organization has (`libs/assignees`: persons, agents and councils copied from `polis.events` and `agora.events`, version-guarded upserts, the `councils` table from migration `TeamAndCouncilAssignees`; teams asked of Polis, `TenancyService.team`), roles `responsible` (at most one active; a new one ends the old, "Reassigned"), `contributor`, `reviewer`, `observer`. Not on done or cancelled work. A deleted person's, or an archived team's, agent's or council's, assignments end (`Person deleted`, `Team archived`, `Agent archived`, `Council archived`). Persons, agents and councils created before Ergon subscribed are unknown until an operator runs Polis's `POST /v1/persons/announce` and Agora's `POST /v1/agents/announce` and `POST /v1/councils/announce` (once per environment; repeating them is harmless). Teams need no backfill.
- **Comments:** `GET`/`POST …/work-items/{id}/comments`, `GET`/`PUT`/`DELETE …/comments/{commentId}` (`If-Match` with the comment's `version`), `GET …/comments/{commentId}/revisions` (WorkComment, above; `work_comments` and `work_comment_revisions`, migration `WorkComments`). Activity `comment_added`, `comment_edited`, `comment_deleted`; events `work-comment.*`.
- **Artifacts:** `GET`/`POST …/work-items/{id}/artifacts`, `DELETE …/artifacts/{linkId}` (WorkArtifact, above; `work_artifacts` and `work_artifact_links`, migration `WorkArtifacts`; `domain/artifact-reference.ts` checks each kind's fields and makes the key an artifact is known by). A task's primary artifact linked as an output, states from Hephaestus's and Proxenos's events (`ArtifactEventsListener`). Activity `artifact_linked`, `artifact_unlinked`; events `work-artifact.*`.
- **Handoffs:** `GET`/`POST …/work-items/{id}/handoffs`, `GET …/handoffs/{handoffId}`, `POST …/handoffs/{handoffId}/accept`, `/decline`, `/cancel` (WorkHandoff, above; `work_handoffs`, migration `WorkHandoffs`; `WorkHandoffsService`, assigning through `WorkAssignmentsService`). Activity `handoff_requested`, `handoff_resolved`; events `work-handoff.*`.
- **Dependencies:** `POST …/work-dependencies` (`blocks` or `relates_to`, across the organization's projects, `work:write` on both sides), `DELETE …/work-dependencies/{id}`, `GET …/work-items/{id}/dependencies` (at most 200 per work item). A `blocks` edge that would close a cycle is refused (`domain/dependency-graph.ts`, with a recursive query for what the blocked item leads to, under a per-organization advisory lock); `relates_to` is stored once, smaller ID first.
- **Permissions** (Krepis): `work:read` / `work:write` in a project, `org:work:read` / `org:work:write` for work outside any project (never with a token limited to one project); session tokens read only. Routes check the organization (`org:read`); `WorkAccess` checks the work item's scope. Writes ask Polis whether the organization and project accept them (`libs/tenancy`, Ergon's own Pistis client `ergon`).
- **Executions** (`WorkExecutionsService`, `work_executions`, migration `WorkExecutions`): Hephaestus's `task.created` with a `workContext` naming a work item of the organization makes an execution (the task, agent, agent version; one per task), and `task.status-changed`, `.succeeded`, `.failed` and `.cancelled` keep its status, failure reason, primary artifact and end in step, in the task's event order (`sourceVersion`; a retried task runs, and ends, again). Kairos's `workflow-run.started` naming a work item of the organization makes a `workflow` execution (the run, workflow and version; one per run, status `running`), and `workflow-run.ended` records how it ended (its `failureCode` as the failure reason; migration `WorkflowExecutions`); `executor` tells them apart. `GET …/work-items/{id}/executions` (newest first, the work item's read permission). Activity `execution_started` / `execution_finished` and events `work-execution.started` / `.completed`. **Ergon's own transitions** (decided; no actor, `WorkItemsService.advance`, each only where the lifecycle allows it): a task created moves its work item from `backlog` or `todo` to `in_progress`; a task whose result waits for review moves it to `in_review`, and one sent back, rejected or not delivered moves it back to `in_progress`; a task succeeded moves it to `in_review`, for a person to decide, and on to `done` when a person approved the result already (`task.succeeded`'s `approvedBy`, `WorkItemsService.finishReviewed`, recorded as that person's approval), unless another of its executions is unfinished, a child is open, or the work has reviewers and they aren't one. It's never `done` without a person's approval. A task that fails or is cancelled before its review changes only its record, and the agent stays responsible. A workflow run moves its work item like a task when it starts; its end changes only its record (its task steps are tasks, which move the work themselves, and its approval steps already asked people). Hephaestus stays the source of truth; reviews of its drafts stay there.
- **Queues** (`WorkQueuesService`, `work_queues`, migration `WorkQueues`; `test/work-queues.e2e-spec.ts`): `GET`/`POST …/work-queues` (a project's with `projectId`), `GET`/`PUT`/`DELETE …/work-queues/{id}`, `GET …/work-queues/{id}/items` (`WorkItemStore.pageMatching`). Events `work-queue.*`.
- **Templates** (`WorkTemplatesService`, `work_templates` and `work_items.template_id` / `template_version`, migration `WorkTemplates`; `test/work-templates.e2e-spec.ts`): `GET`/`POST …/work-templates` (with `projectId`, that project's and the organization's; `status`), `GET`/`PUT …/work-templates/{id}`, `POST …/{id}/archive`, `POST …/{id}/work-items`. Events `work-template.*`.
- **Tools for agents** (`libs/work-items/src/tools`: `workToolServer`, an `McpServer` per request on Ergon's services, and `WorkToolsController`; `test/work-tools.e2e-spec.ts`): above.
- **Commands** (`WorkItemCommands`, `work-item-commands.ts`; `work_items.creation_key`, migration `WorkItemCreationKeys`; `test/work-item-commands.e2e-spec.ts`): `work-item.create`, `work-item.transition` (`WorkItemsService.transitionByCommand`) and `work-item.assign` (`WorkAssignmentsService.assignByCommand`), above.
- **Deleted organizations and projects** (`../docs/deletion.md`): Krepis's `TenantPurgeModule`, with `references` from the work items' parts to `work_items` (and comment revisions to comments), so a project's purge finds them; `WorkPurge` deletes the artifacts linked only to a deleted project's work first (`test/project-purge.e2e-spec.ts`).
- **Events** through the outbox to `ergon.events`; consumed: Polis's `person.*` and `team.archived`, Agora's `agent.created` / `.archived` and `council.created` / `.archived`, Hephaestus's `task.*`, `artifact.created` and `artifact.status-changed`, Proxenos's `git.pull-request.updated`, and Kairos's `workflow-run.started` and `.ended` (queues `ergon.polis-events`, `ergon.agora-events`, `ergon.hephaestus-events`, `ergon.proxenos-events`, `ergon.kairos-events`).

```bash
pnpm start:dev   # after `pnpm env:sync` at the root (../); build, migrate, watch (port 3013)
pnpm test                                # unit tests (the lifecycle, the dependency graph)
pnpm test:e2e                            # the API against Postgres and RabbitMQ (Testcontainers)
pnpm generate:api                        # types and Zod from ../contracts/ergon.*.yaml
```

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Ergon's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Every route `RATE_LIMIT_DEFAULT` (1,200 a minute per caller); no named limits yet. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## What Ergon must not own

- **Organizational structure:** organizations, departments, teams, memberships, projects, hierarchy (Polis).
- **Identity:** users, authentication, tokens, service accounts (Pistis).
- **Agent and council definitions:** configuration, capabilities, versions, templates (Agora).
- **Running agents:** the runtime, execution state, sandboxes, model calls (Hephaestus, through Pylon).
- **Workflows:** definitions, executions, schedules, retries, waits, approval steps inside workflows (Kairos). Ergon has no workflow engine.
- **External integrations:** OAuth connections, provider APIs, credentials, webhooks (Proxenos).
- **Project knowledge:** its lifecycle, approval, versions and retrieval (Seshat).
- **File storage** (Loculus).
- **Policy decisions** (Themis).
- **Notification delivery** and inboxes (Kerykes).
- **A user interface** (Iris).
- **Shared libraries and contracts** (Krepis, contracts).
- **Secrets** of any kind (OpenBao).
