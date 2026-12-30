# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Episteme

Episteme is the Aether OS service for **knowledge management and governance**: the canonical record of what an organization knows, who is accountable for it, where it applies, which version is authoritative, and whether it may be used. *Epistēmē* is Greek for "knowledge, understanding": knowledge that has been examined and can be relied on, as opposed to opinion.

Package: **`@aether-os/episteme`**.

Status: **the core is built** (What's built, below): resources with Markdown versions, review, publication, scopes, stewards and the audit, behind the contracts (The contracts, below), on port `3014`. This file is the starting point for building the rest. It says what Episteme owns, how it fits with the other services, and which rules its code must follow.

- Statements without a marker are **decided**: they follow from the platform's agreed design (`../CLAUDE.md`, `../docs/*.md`) or from Episteme's mission.
- **(Proposal)** marks a recommendation that still needs validation. Implement it only after it's confirmed, or as the smallest version that can be changed cheaply.
- **Open questions** are listed in their own section near the end. Don't settle them silently in code: ask, or write the decision into this file first.

Read the root `../CLAUDE.md` first. It describes the platform, the shared conventions (Krepis, contracts, events, identity) and how the workspace is built. Read `../docs/knowledge.md` and `../seshat/CLAUDE.md` before changing anything in this file: Seshat already holds part of what Episteme is meant to own (below, **Current state**).

## Decisions

Settled with the platform's owner (open questions 1, 2, 3, 5 and 8 (2's import details too), and parts of 4, 6 and 10). The sections below follow them.

| Question | Decision |
|---|---|
| **Service names** | The **repository's names**: Proxenos for external integrations, Themis for policy (with OPA and APS), Krepis and `@aether-os/contracts` for shared code, schemas and tool contracts, Kerykes for notifications. Events follow the repository's convention, `<aggregate>.<past-tense verb>` with kebab-case aggregates: `knowledge-version.published`, not `knowledge.version.published`. |
| **Seshat migration** | **New kinds of knowledge first.** Episteme starts with the knowledge Seshat doesn't hold: policies, procedures, runbooks, handbooks and the like. Seshat keeps its project and department items (and their lifecycle) for now. Once Episteme's model is proven, Seshat's items move over with an import that **keeps their IDs and versions**, so the versions tasks pinned still resolve (as Agora took Hephaestus's agents, `pnpm import:hephaestus`). Seshat stays the indexing and retrieval layer throughout. **The import's details** (2026-12-25, open question 2): proven after a quarter of an organization on Episteme with reviews, schedules and re-indexing in use and the vocabulary experiment's first results; written items move (same IDs, versions kept, types mapped, provenance kept), documents stay Seshat's; a lighter lifecycle per type for facts, conventions and lessons; `knowledge:write` and `org:knowledge:write` give way to Episteme's permissions; `knowledge-item.*` stops for written items; `propose_knowledge` drafts in Episteme. |
| **Drafts and versions** | **A draft is a version in the `draft` state**, editable in place until it's submitted. From submission on, a version isn't edited (a request for changes or a withdrawal returns it to `draft`). Published versions never change. **At most one draft per resource at a time.** `title` and `description` belong to the resource and **aren't versioned** with the content: they change in place, recorded in the audit. |
| **The first contracts** | **The core first:** resources, versions (Markdown drafts, submit, review, approve, publish, restore, diff), the two lifecycles, scopes, stewards, the audit and their events (`../contracts/episteme.openapi.yaml`, `../contracts/episteme.asyncapi.yaml`). Taxonomy beyond the fixed type list, relationships, indexing status, review schedules and expiry, and access restrictions are added as their open questions (6 to 11, 13) are settled. |
| **Permissions** | **Extend `knowledge:*`:** organization permissions `org:knowledge:read` (owners, admins, members, viewers), `org:knowledge:draft` and `org:knowledge:review` (owners, admins, members), `org:knowledge:publish` and `org:knowledge:govern` (owners and admins), in Krepis's table. A project's resources use the project's existing `knowledge:*` (Permissions by owner, below). Seshat's `knowledge:write` / `:approve` and `org:knowledge:write` stay until the migration (open question 2). |
| **Owners** | **A resource belongs to the organization, or to one of its projects or departments** (`projectId` / `departmentId`, at most one), chosen when it's created and never changed. Seshat indexes each one where it belongs: a project's as the project's knowledge, a department's as the department's, the organization's organization-wide. |
| **Permissions by owner** | **The organization's and a department's resources take `org:knowledge:*`; a project's take the project's existing `knowledge:*`**, as Seshat's items do: read `knowledge:read`, draft and submit `knowledge:propose`, review and publish `knowledge:approve` (people only), govern `project:manage`. No new project-level permissions. A project the caller can't read hides its resources (404, and left out of lists). |
| **Stewards** (part of question 4) | **Polis persons**, as Ergon's assignments: a person can be accountable before they sign up, and acts once linked to a Pistis user. Teams and departments as owners come later. |
| **Approvals** (question 6, settled 2026-12-30) | From one of the resource's approvers, or from anyone holding `org:knowledge:publish` when it names none. **How many, and whether the author may give one, is an Episteme setting per organization and knowledge type** (`knowledge_review_rules`, `org:knowledge:govern`, Atlas's Taxonomy page), not a Themis policy: 0 to 3 approvals from different persons (0: submitting approves it, and publishes it when the submitter may publish; an agent's waits for a person), whether the author may approve (`SELF_APPROVAL`), whether agents may draft the type at all (`AGENTS_MAY_NOT_DRAFT`). The defaults are what was built before: one approval, the author may approve, agents may draft. A review keeps the number it was opened with. |
| **Restricted resources** (question 11, settled 2026-12-30) | **An access list per resource:** `organization` (the default: everyone with the owner's read permission) or `restricted`, open only to its stewards, the persons, teams and departments (Polis's) and service accounts (Pistis's) named, and whoever may govern it. Everyone else gets a 404 for it and everything under it, and doesn't see it in lists, lookups, relationships or exports. **Reviewers and approvers read it** because they're stewards. Seshat filters the same way: each item it keeps carries `restricted`, and it asks Episteme (`POST …/knowledge/readable`, the caller's token) before serving one's passages, failing closed. Rules beyond the list wait for Themis. |
| **Indexing in Seshat** | **Where the resource belongs, by keywords first, status back both ways.** Seshat indexes each published version as one read-only item: a project's in the project, a department's in the department, the organization's in every project and department (Seshat's first organization-wide items). Embeddings for the organization's and departments' wait for Pylon to charge an organization. Seshat answers each publication with `knowledge-indexing.completed` / `.failed`, which Episteme keeps on the version (`indexing`). |
| **Taxonomy** (question 8) | **Per organization.** Each organization keeps its own **categories**, a tree **two levels deep** (a category and the ones under it; names unique among siblings, ignoring case), and a **metadata schema per knowledge type**: a list of typed fields (text, number, date, yes or no, one of a list, link; required or not), not JSON Schema, so Atlas and Iris can render them as forms. A resource is filed under at most one category; its **metadata is unversioned**, like its title and tags, changed in place and audited. The knowledge types stay the platform's fixed list; types of an organization's own come later. Governed in Atlas (`org:knowledge:govern`). |
| **Re-indexing** | **An event, not a command:** asking for one resource or the whole organization sets each published version's `indexing` back to `pending`, audits it and publishes `knowledge-version.reindex-requested`, which Seshat consumes like a publication and answers the same way (`knowledge-indexing.completed` / `.failed`). Episteme stays unaware of how Seshat indexes, and the request survives Seshat being down (outbox, inbox). The proposed `knowledge.reindex` command on `seshat.commands` isn't built. |
| **Indexing status** (part of question 10) | **Per version, and an organization's list for governors:** every version carries `indexing`; `GET …/knowledge/indexing` lists the published versions that failed or are still pending (`org:knowledge:govern`), shown on Atlas's Knowledge resources page with re-indexing. A version that failed to index **stays published and authoritative**, only not findable; Atlas flags it until it's indexed. **Its owners are told** (2026-12-25): a new failure is published (`knowledge-version.indexing-failed`, once per failure, not again for one already recorded) and Kerykes tells the resource's owner stewards, by inbox and email, naming its kind, never Seshat's reason. |
| **Converting files** | **Into a draft's Markdown, on request:** a ready attachment of a draft (Markdown, text, HTML, Word `.docx`, PDF; at most 10 MB) is converted by Episteme (`mammoth`, `turndown`, `unpdf`) and replaces or is appended to the draft's content, redacted like any content and audited as an edit naming the file. The file stays attached. Scanned PDFs (no text) are refused; OCR is Seshat's plan, not Episteme's. |
| **Content format** | **Markdown** is the authoring and stored format. It is what Seshat indexes and agents read today, versions compare as text diffs, and imports convert to it. A rich-text editor can come later on top of Markdown. Files (PDF, `.docx`) are attachments in Loculus, not the content format. |

## Aether OS, briefly

Aether OS combines two capabilities:

- **Agent factory:** define, configure, evaluate, deploy and operate AI agents and agent councils.
- **Organizational operating system:** give humans and agents the organization's context, responsibilities, knowledge, resources and work.

People and agents are both participants in the organization. They belong to departments and teams, work on projects, use the organization's knowledge and do assigned work. The platform is made of independently deployable services. Each owns one domain and its data, and they talk through explicit HTTP APIs and RabbitMQ events, never through each other's databases.

## Mission

Episteme makes organizational knowledge **trusted, structured and governed**, so that people and agents can rely on it. For any piece of knowledge it answers:

- What knowledge does this organization have?
- Which documents, policies and procedures are authoritative, and which version is valid now?
- Who owns it, and who maintains, reviews and approves it?
- Which departments, teams and projects is it relevant to?
- Has it been reviewed and approved, and when must it be reviewed again?
- Which people and agents may use it? What is shared across the organization, and what is restricted?
- Where did it come from, and what changed?
- How can it be found, kept current and improved?

It is not a document management system. Knowledge is a **first-class organizational asset**, with an identity that outlives any one file, version or storage location.

### Principles

1. **Ownership.** Every knowledge resource has an accountable owner (a person, or an ownership arrangement through a team or department).
2. **Context.** Knowledge belongs to one organization and may apply to its departments, teams and projects.
3. **Lifecycle.** Resources are drafted, reviewed, approved, published, superseded and archived.
4. **Versioning.** Every change is traceable. Published content is never silently overwritten.
5. **Governance.** Publication and access are subject to authorization and policy.
6. **Discoverability.** People and agents can find what is relevant to them.
7. **Reuse.** One resource can apply to several organizational contexts.
8. **Auditability.** Important changes and governance decisions are recorded.
9. **Storage independence.** Episteme owns knowledge metadata and lifecycle, not the bytes (Loculus).
10. **Retrieval independence.** Episteme isn't coupled to a vector store or an embedding provider (Seshat, Pylon).

## Service names in this file

The brief that started Episteme used some service names that differ from this repository. This file uses **the repository's names** (decided, **Decisions**). The table maps the brief's names to them.

| Responsibility | Name in this repository | Name in Episteme's brief |
|---|---|---|
| External integrations: OAuth connections, provider APIs, webhooks | **Proxenos** (`../proxenos`) | Kerykes |
| Notifications: inboxes, email, later Slack and Teams | **Kerykes** (`../kerykes`) | (not mentioned) |
| Policies and their enforcement (APS) | **Themis** (planned) with OPA, enforced through APS in Hephaestus | Aegis Control |
| Shared SDKs, tool contracts, schemas, helpers | **Krepis** (`@aether-os/krepis`) and **contracts** (`@aether-os/contracts`) | Forge |
| Model calls and embeddings | **Pylon** (`../pylon`) | (not mentioned) |
| Automations: event-driven triggers bound to agents | **Kairos** (`../kairos`) | Kairos (described as a general workflow orchestrator) |

Kairos is narrower in this repository than in the brief: today it binds triggers (GitHub issue events) to agents and creates tasks in Hephaestus. Schedules are now built, and so are workflows with waits, branches and human approval steps (`../docs/workflows.md`, 2026-12-10), started by automations. Anything Episteme expects from "Kairos as a workflow engine" is a dependency to confirm, not something to rely on (Open questions, 7).

## Where Episteme sits

```mermaid
flowchart LR
    Iris["Iris<br/>workspace UI"]
    Atlas["Atlas<br/>management UI"]
    Episteme["Episteme<br/>knowledge governance"]
    Seshat["Seshat<br/>indexing and retrieval"]
    Polis["Polis<br/>organizations, departments,<br/>teams, persons, projects"]
    Pistis["Pistis<br/>identity, tokens"]
    Loculus["Loculus<br/>files"]
    Ergon["Ergon<br/>work (design only)"]
    Kairos["Kairos<br/>automations"]
    Proxenos["Proxenos<br/>external systems"]
    Themis["Themis<br/>policies (planned)"]
    Hephaestus["Hephaestus<br/>agent runtime"]
    Kerykes["Kerykes<br/>notifications"]
    Bus[("RabbitMQ")]

    Iris --> Episteme
    Atlas --> Episteme
    Episteme -->|organizational IDs| Polis
    Episteme -->|verifies tokens| Pistis
    Episteme -->|file references| Loculus
    Episteme -->|index published versions| Seshat
    Episteme -->|external sources via| Proxenos
    Episteme -->|asks| Themis
    Episteme --> Bus
    Bus --> Seshat
    Bus --> Kerykes
    Bus --> Kairos
    Ergon -.->|links work to resources| Episteme
    Hephaestus -->|agents search| Seshat
    Hephaestus -->|agents read, propose| Episteme
```

## Service ownership boundaries

| Service | Owns | What it means for Episteme |
|---|---|---|
| **Polis** | Organizations, departments, teams, persons, memberships, projects | Episteme stores Polis IDs (organization, department, team, project, person) and never keeps its own organizational entities. It may cache display names, marked non-authoritative. |
| **Pistis** | Users, authentication, tokens, service accounts, API keys | Every request carries a Pistis token, verified through Krepis. A Polis **person** is not a Pistis **user**: a person may have no account (`../polis/CLAUDE.md`, Persons). Ownership names a person or a user deliberately (Open questions, 4). |
| **Agora** | Agent and council definitions and versions | Episteme refers to agents only through the principal on a token (a service account) or an Agora agent ID in provenance. It defines no agents. |
| **Hephaestus** | Running agents, tasks, sessions | Agents reach Episteme with task or session tokens, through tools Hephaestus offers. Episteme never runs an agent. |
| **Ergon** | Work items, assignments, artifacts, handoffs (design only) | Ergon owns the work item; Episteme owns the governed resource it produces or needs. They link by ID. |
| **Kairos** | Automations (triggers bound to agents) | It may start knowledge work (a scheduled review, an import) once it supports it. Episteme owns the lifecycle; Kairos owns running the workflow. |
| **Seshat** | Indexing, chunking, embeddings (through Pylon), search, retrieval tools | Episteme asks Seshat to index **published** versions and reads indexing status back. It never chunks, embeds or ranks. |
| **Loculus** | Files in S3-compatible storage, signed URLs | Attachments and binary content live in Loculus. Episteme stores Loculus file IDs, never signed URLs (`../CLAUDE.md`, Design rule). |
| **Proxenos** | Connections to external systems, OAuth, webhooks | Importing or synchronizing from external knowledge platforms goes through Proxenos. Episteme holds no provider credentials. |
| **Themis** (planned) | Versioned policy sets served to OPA (APS) | Policy decisions (who may use what, retention rules) come from it once built. Episteme has no policy engine of its own. |
| **Kerykes** | Notifications | Episteme emits events (review requested, review due); Kerykes decides whom to tell. |
| **Iris / Atlas** | The workspace and the management UI | Both call Episteme's API. No backend-for-frontend service is created for them. |

## Current state of the platform

Episteme doesn't exist yet, but its domain isn't empty. Read this before designing anything.

| What | Where it lives today | Notes |
|---|---|---|
| **Knowledge items with a lifecycle** | **Seshat** (`../docs/knowledge.md`, built) | Typed items (`document`, `decision`, `fact`, `convention`, `architecture`, `lesson`) per project and per department. Lifecycle `proposed → accepted → superseded / rejected / retired`. Versions on every edit. `source` provenance (`person`, `task`, `council`, `document`, `repository`, …). `reviewBy` dates. Events `knowledge-item.*`. |
| **Approval** | Seshat | People with `knowledge:write` create items as accepted. Agents and session tokens only propose. `knowledge:approve` accepts, rejects, retires. |
| **Permissions** | Krepis's fixed role → permission table | `knowledge:read`, `knowledge:write`, `knowledge:propose`, `knowledge:approve` (project scope), `org:knowledge:write` (department items). |
| **Documents** | Files in Loculus, or repository files read through Proxenos, indexed by Seshat | Content lives once, in Loculus or the repository. Seshat keeps a reference. |
| **Agents' knowledge tools** | Hephaestus | `search_knowledge`, `get_knowledge`, `read_knowledge`, `propose_knowledge`, all calling Seshat with the task token. |
| **Pinned context** | Hephaestus tasks pin Seshat item versions at creation | Pinned versions must stay readable, whatever Episteme does. |
| **Iris's Knowledge page** | Iris, against Seshat | Search, write, upload, review proposals. |

So the brief's split (Episteme governs, Seshat retrieves) **moves an existing responsibility out of a built service**. That is a migration, not a green field:

- Seshat's knowledge items, their lifecycle, approvals, versions and provenance become Episteme's knowledge resources.
- Seshat keeps indexing, passages, embeddings, hybrid search and the retrieval tools.
- `../docs/knowledge.md`, `../seshat/CLAUDE.md`, `../ergon/CLAUDE.md` (which says Ergon must not own "project knowledge … (Seshat)") and the root `../CLAUDE.md` all describe the current split and must change with it.

**Decided (Decisions, Seshat migration):** Episteme first owns the new kinds of knowledge (policies, procedures, runbooks, handbooks) while Seshat keeps project and department items. Seshat's governance moves over once Episteme's model is proven, with an import that keeps item IDs and versions (as Agora did with `pnpm import:hephaestus`), so pinned task context still resolves. Until that import, Seshat's items and Episteme's resources live side by side, and the docs above stay as they are. The details of the import (permissions, Seshat's `knowledge-item.*` events, Iris's Knowledge page, Hephaestus's `propose_knowledge`) are settled in open question 2.

## What Episteme owns

- **KnowledgeResource:** the identity, metadata and status of a governed piece of knowledge.
- **KnowledgeVersion:** immutable content versions and their history.
- **Content references:** inline structured or Markdown content, Loculus file references, external references.
- **The lifecycle:** drafting, review, approval, publication, superseding, archival, and the scheduled reviews and expirations that drive it.
- **Ownership and governance roles:** owners, maintainers, reviewers, approvers, per resource.
- **Organizational scope:** which organization, departments, teams and projects a resource applies to.
- **Taxonomy:** knowledge types, categories, tags and metadata schemas.
- **Relationships** between resources.
- **Provenance:** where a resource came from and how it was transformed.
- **Governance audit:** who did what, when and why, for every lifecycle and governance change.
- **Indexing requests and indexing status** as Episteme sees them (what it asked Seshat to index, and what Seshat reported). Not the index itself.

## Domain model

Names are the domain's. Tables and API payloads follow from it, but aren't it. **(Proposal)** for everything beyond the entities' existence and the rules marked decided.

```mermaid
erDiagram
    KNOWLEDGE_RESOURCE ||--o{ KNOWLEDGE_VERSION : "has"
    KNOWLEDGE_RESOURCE ||--o| KNOWLEDGE_VERSION : "published version"
    KNOWLEDGE_RESOURCE ||--o{ KNOWLEDGE_SCOPE : "applies to"
    KNOWLEDGE_RESOURCE ||--o{ STEWARDSHIP : "owned, maintained, reviewed by"
    KNOWLEDGE_VERSION ||--o{ ATTACHMENT : "has"
    KNOWLEDGE_VERSION ||--o{ REVIEW : "reviewed in"
    REVIEW ||--o{ REVIEW_DECISION : "decided by"
    KNOWLEDGE_RESOURCE ||--o{ RESOURCE_RELATIONSHIP : "from / to"
    KNOWLEDGE_RESOURCE }o--o{ CLASSIFICATION : "classified as"
    KNOWLEDGE_RESOURCE ||--o| PROVENANCE : "came from"
    KNOWLEDGE_VERSION ||--o{ INDEXING_RECORD : "indexed as"
    KNOWLEDGE_RESOURCE ||--o{ GOVERNANCE_EVENT : "audited by"
```

### KnowledgeResource

The stable identity of a piece of knowledge, independent of its content and where that content is stored.

- **Fields to consider:** `id` (UUIDv7), `organizationId`, `knowledgeType`, `title`, `description`, `status` (the resource's lifecycle, below), `currentVersionId` (the latest version), `publishedVersionId` (the authoritative one, or none), `reviewDueAt`, `publishedAt`, `expiresAt`, `tags`, `metadata` (validated against the type's schema, if it has one), `createdBy`, `updatedBy`, `createdAt`, `updatedAt`, `version` (the row's version, the `aggregateVersion` of its events).
- **Decided:** every resource has exactly one `organizationId`, set at creation and never changed. There are no cross-organization resources.
- **Decided:** the identity is stable. Retitling, moving between scopes or replacing the content never makes a new resource. Superseding by a *different* resource is a relationship (below), not an identity change.
- **Decided:** `title` and `description` belong to the resource and aren't versioned with the content. They change in place, and each change is in the audit.

### KnowledgeVersion

One immutable snapshot of a resource's content.

- **Fields to consider:** `id`, `resourceId`, `number` (1, 2, 3 … per resource), `content` (inline, or a reference), `contentFormat`, `checksum` (SHA-256 of the canonical content, for idempotent indexing and integrity), `changeSummary`, `authoredBy`, `createdAt`, `basedOnVersionId` (the version it was edited from, for restores and conflict detection), `state` (the version's lifecycle, below).
- **Decided:** a draft is a version in the `draft` state, editable in place by its maintainers. From submission on it isn't edited; a request for changes or a withdrawal returns it to `draft`, and an approval is recorded against its checksum, so what was approved is what gets published. Any later change is a new version.
- **Decided:** at most one draft per resource at a time. Starting a new draft while one exists is refused; the existing draft is edited instead.
- **Decided:** a published version is never edited or deleted. It stays readable for audit and for anything that pinned it (tasks pin versions, `../docs/tasks.md`).
- **Decided:** restoring an older version creates a **new** version with that content (`basedOnVersionId` pointing at the old one). History is never rewritten.

### Content

- **Decided:** binary files and attachments live in **Loculus**. Episteme stores the Loculus file ID and its checksum, never a signed URL. Uploads follow Loculus's flow (declare, signed `PUT`, complete).
- **Decided:** content isn't chunked, embedded or vectorized here. That is Seshat's.
- **Decided:** a version's content is **Markdown**: what people write, what is stored, what Seshat indexes and what agents read. Versions compare as text diffs, and the checksum is over the Markdown. Imports convert to Markdown, keeping the original as an attachment where useful. A rich-text editor in Iris or Atlas can come later, writing Markdown.
- Files (PDF, `.docx`, images) are **attachments** in Loculus, referenced from a version. An external reference (a URL, or an external system's ID through Proxenos) is provenance, not content.
- **Decided:** content is untrusted input. It's stored and served as data, sanitized when rendered (Iris, Atlas), and never interpreted as instructions (Security, below).

### KnowledgeScope

Where a resource applies, as many-to-many associations: `(resourceId, scopeType, scopeId)` with `scopeType` in `organization | department | team | project`.

- **Decided:** a resource can apply to several departments, teams and projects at once. It's never forced into one department or one team.
- **Decided:** an organization-wide resource has an `organization` scope (or no narrower scope). It never needs an artificial department or team.
- **Decided:** scope IDs are Polis IDs, checked against Polis when set (an archived department refuses new associations, as Polis's own rules do). Polis stays the source of truth for the organizational structure.
- **Decided:** **scope is not authorization.** Being in a department a resource applies to grants nothing. Scope says where knowledge is *relevant* (for discovery, ranking, defaults); access is decided by permissions and policy (Security, below).
- **(Proposal)** Episteme keeps a version-guarded copy of what it needs from Polis's events (the status of organizations, departments, teams and projects; a project's department), like Seshat and Hephaestus do, so it can refuse writes to archived scopes without calling Polis on every request.

### Stewardship (ownership and governance roles)

Who is accountable and who takes part: `(resourceId, role, principal)` with `role` in `owner | maintainer | reviewer | approver`.

- **Decided:** every resource has at least one owner from creation. A resource can't be left without an owner: transferring ownership names the new owner in the same change.
- **Decided:** ownership and stewardship are **accountability, not access.** An owner still needs the permissions to act. Being made a reviewer doesn't grant read access the reviewer wouldn't otherwise have. Policy may require it (Open questions, 11).
- **Principals to consider:** a Polis person, a Pistis user, a Polis team or department (ownership held collectively), and for maintainers possibly a service account (an agent maintaining a runbook). Which ones each role accepts is Open questions, 4.
- **Decided:** stewardship refers to Polis and Pistis IDs only. No duplicate people or teams.

### Review and approval

- **Fields to consider:** a `Review` per version submitted (`versionId`, `requestedBy`, `requestedAt`, `dueAt`, `state`: `open`, `approved`, `rejected`, `withdrawn`), assigned reviewers, and `ReviewDecision`s (`reviewer`, `decision`: approve, reject or request changes, `comment`, `decidedAt`).
- **Decided:** an approval is recorded against a **specific version** (its ID and checksum), so what was approved is exactly what gets published.
- **Decided:** approving, rejecting and publishing are a principal's recorded decisions, with who, when and (for rejections) why.
- **(Proposal)** the platform's existing rule carries over: **people approve, agents propose.** Task and session tokens may draft and submit, never approve or publish, unless a policy explicitly allows it for a knowledge type (Open questions, 12).
- How many approvals a type needs, and from whom, is Open questions, 6.

### Classification (taxonomy)

- **Knowledge types**, from a platform vocabulary to start with: `policy`, `procedure`, `standard_operating_procedure`, `guideline`, `handbook`, `technical_documentation`, `architecture_decision`, `runbook`, `onboarding`, `business_rule`, `faq`, `research`, `principle`, `reference`. **(Proposal)** these, plus Seshat's (`document`, `decision`, `fact`, `convention`, `architecture`, `lesson`) mapped onto them for the migration.
- **Tags** (free-form, normalized) and **categories** (a shallow, curated tree).
- **Built:** a **metadata schema per knowledge type and organization** (Decisions, Taxonomy): typed fields, checked whenever a resource's metadata is written, e.g. a policy's `effectiveFrom` and `regulatoryReference`.
- **Decided:** no ontology engine, no reasoner, no RDF store. A flat vocabulary, a shallow category tree and tags, until a concrete requirement needs more. The organization's own terms are **concepts** (Concepts, below): SKOS's model in JSON, exported as JSON-LD or Turtle, still without a store.
- **Built:** categories per organization, two levels deep (Decisions, Taxonomy).

### ResourceRelationship

Typed, directed links between resources of the same organization: `related_to`, `depends_on`, `supersedes`, `implements`, `describes`, `references`, `part_of`, `derived_from`.

- **Fields to consider:** `fromResourceId`, `toResourceId`, optionally `toVersionId` (a link to a specific version, e.g. "derived from version 3"), `type`, `createdBy`, `createdAt`.
- **Decided:** relationships never cross organizations.
- **Decided:** stored as rows in Episteme's Postgres and queried with SQL (recursive CTEs for impact analysis: "what depends on this policy?"). **No graph database** until a concrete requirement needs one.
- **Decided (built):** `supersedes` is set by the lifecycle (a published resource replacing another), not freely, so "what's current" can't be contradicted by a hand-made link.
- Representation and query details are Open questions, 9.

### Provenance

Where a resource came from: `sourceType` (`internal`, `import`, `sync`, `derived`, `ai_generated`, `work_artifact`, and Seshat's existing `person`, `task`, `council`, `document`, `meeting`, `repository` for the migration), `sourceSystem` (an external system, through Proxenos), `externalId`, `sourceUrl`, `importedAt`, `originalAuthor`, and a `transformations` history (converted, summarized, translated, by whom or what).

- **Decided:** an external system stays authoritative for its own records. Episteme keeps a governed copy with its provenance, and says so.
- **Decided:** **AI-generated knowledge is never published automatically.** It enters as a draft or proposal with `ai_generated` provenance (the agent, its Agora version, the task or session), and follows the same review as anything else. A policy may add stricter rules for it, never looser ones by default (Open questions, 12).
- **Decided:** a resource created from an Ergon work artifact keeps the work item and artifact IDs in its provenance. Ergon keeps the work. Episteme keeps the knowledge.

### Governance audit

- **Decided:** every lifecycle transition, review decision, ownership change, scope change, access restriction change and indexing request is recorded as a `GovernanceEvent` (who, which principal type, when, what changed, why where given), in the same transaction as the change.
- **(Proposal)** the audit log is Episteme's own table, read through its API, distinct from the outbox (which is for delivery to other services) but written in the same transaction.

## The contracts (built)

`../contracts/episteme.openapi.yaml` (0.8.0) and `../contracts/episteme.asyncapi.yaml` (0.7.0), generated in `libs/core` (`pnpm generate:api`). Beyond the Decisions above, they settle:

- **Paths:** `/v1/organizations/{organizationId}/knowledge/resources[/{resourceId}]`, with its `archive`, `scopes`, `stewards`, `audit`, and `versions[/{versionId}]` with `diff?against=`, `submit`, `withdraw`, `decisions`, `reviews` and `publish`. Everything else in the endpoint table below is still a proposal.
- **One open version:** a resource has at most one version in `draft` or `in_review` (`DRAFT_EXISTS`), so a request for changes never leaves two drafts. Creating a resource creates its first draft.
- **Restoring** is `POST …/versions` with `basedOnVersionId` and no `content`.
- **Decisions are posted on the version** (`POST …/versions/{id}/decisions`), on its open review; `GET …/versions/{id}/reviews` lists each submission (`round`) with its decisions. Reviewers and approvers are the resource's stewards in those roles; per-review assignment comes later.
- **Who may do what**, on top of the permissions: a draft is edited and submitted by its author or the resource's owners and maintainers; a resource's title, tags, scopes and stewards are changed by its owners or with `org:knowledge:govern`; deleting (only never-published resources) and archiving by its owners or with `org:knowledge:publish`. Only people decide and publish: Krepis gives `org:knowledge:review` and `:publish` to users only, so a service account or session is refused (403).
- **Scopes** are departments, teams and projects; none means wherever its owner is (no `organization` scope row).
- **Owners** (0.2.0): `projectId` and `departmentId` on the create request and the resource, filters `projectId`, `departmentId` and `owner` (`organization`, `project`, `department`) on the list, `PROJECT_ARCHIVED` and `DEPARTMENT_ARCHIVED`; every route checks the organization (`org:read`) and the service the permission for the owner. Events carry the owner in the snapshot and the project as the envelope's `projectId`.
- **Concurrency:** `If-Match` with the resource's `version` (one counter for the resource and its versions, also the events' `aggregateVersion`), and with a draft's `revision` for editing and submitting it.
- **Events** have the resource as aggregate and carry IDs, states and checksums only (no titles, content or personal data); Seshat reads a published version's content from `GET …/versions/{id}` with `platform:read`. The review withdrawal is `knowledge-version.returned` (`withdrawn`), so `knowledge-version.withdrawn` keeps its meaning: no longer current.
- **Indexing** (0.3.0): every version has `indexing`, null until it's published, then `pending` until Seshat answers (`knowledge-indexing.completed` / `.failed` on `seshat.events`), then `indexed` (with Seshat's `itemId` and `chunkCount`) or `failed` (with `error`).
- **Concepts** (0.4.0, Concepts below): the `concept` type, `fields` on the create and version requests and on every version (null for types without fields), `GET …/concepts` and `GET …/concepts/{resourceId}`, and the codes `UNKNOWN_CONCEPT`, `CONCEPT_CYCLE`, `CONCEPT_LABEL_TAKEN` and `CONCEPT_IN_USE`. Events don't carry `fields` (they carry IDs only, as every event here): Seshat reads them from the version.
- **The vocabulary's tools** (0.5.0): `GET …/concepts/{resourceId}/related?depth=1..3` (`ConceptGraph`), `GET …/concepts/export?format=jsonld|turtle`, `POST …/concepts/imports` (`ConceptImportRequest` / `ConceptImportResponse`), `GET …/concepts/misses` (`ConceptMissList`), and `broaderIds` on every `ConceptSummary`.
- **Governance over time** (0.6.0 / 0.4.0, What's built, Governance over time):
  - `PUT …/review-schedule` (`reviewIntervalDays`, `expiresAt`) and `POST …/confirm-review`; the resource carries `reviewIntervalDays`, `reviewDueAt`, `lastReviewedAt`, `expiresAt` and `supersededBy`.
  - `POST …/supersede` (`byResourceId`); `GET`/`POST …/relationships`, `DELETE …/relationships/{id}`, `GET …/dependents?depth=1..3`.
  - Attachments on a version: `POST …/versions/{id}/attachments`, `DELETE …/{attachmentId}`, `POST …/{attachmentId}/complete`, `GET …/{attachmentId}/download`; every version carries `attachments`.
  - Codes `UNKNOWN_RESOURCE`, `RELATIONSHIP_EXISTS`, `RELATIONSHIP_CYCLE`, `ATTACHMENTS_PENDING`, `TOO_MANY_ATTACHMENTS`, `NOT_READY`, `UPLOAD_INCOMPLETE`.
  - Events `knowledge-resource.review-due`, `.reviewed`, `.expired`, `.superseded` and `knowledge-relationship.added` / `.removed`; `knowledge-version.withdrawn` gains the reasons `resource_expired` and `resource_superseded`.
- **Taxonomy, conversion and re-indexing** (0.7.0 / 0.5.0, Decisions):
  - `GET`/`POST …/knowledge/categories`, `PUT`/`DELETE …/categories/{id}` (`If-Match`); `GET …/knowledge/type-schemas`, `PUT`/`DELETE …/type-schemas/{knowledgeType}`; `categoryId` and `metadata` on the create and update requests and on every resource (left out of an update, they stay); the list's `categoryId` filter takes a category's children too.
  - `POST …/versions/{id}/attachments/{attachmentId}/convert` (`mode`: `replace` or `append`, the draft's `revision` as `If-Match`).
  - `POST …/resources/{id}/reindex` (202, `NOT_PUBLISHED`), `POST …/knowledge/reindex` (`only`: `failed` or `all`, at most 1,000, `truncated`), `GET …/knowledge/indexing?status=failed|pending`.
  - Codes `NOT_PUBLISHED`, `UNKNOWN_CATEGORY`, `CATEGORY_EXISTS`, `CATEGORY_TOO_DEEP`, `CATEGORY_IN_USE`, `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE`; audit action `reindex_requested`.
  - Events `knowledge-version.reindex-requested`, `knowledge-category.created` / `.updated` / `.deleted` and `knowledge-type-schema.updated` / `.deleted` (the category or the kind as aggregate, no project); the resource snapshot carries `categoryId`, and `changedFields` `category` and `metadata`.
- **Indexing failures** (asyncapi 0.6.0): `knowledge-version.indexing-failed` (the resource snapshot, `versionId`, Seshat's `error`, `failedAt`), for Kerykes.
- **Restrictions and review rules** (0.8.0 / 0.7.0, Decisions): `access` on every resource (`KnowledgeResourceAccess`: `mode`, `persons`, `teams`, `departments`, `serviceAccounts`) and on the create request, `PUT …/resources/{id}/access` (`If-Match`; `org:knowledge:govern`, or its owners), `POST …/knowledge/readable` (which of a list of resource IDs the caller may read); `GET …/knowledge/review-rules`, `PUT`/`DELETE …/review-rules/{knowledgeType}`; each review carries `approvalsRequired`; codes `ALREADY_APPROVED`, `SELF_APPROVAL`, `AGENTS_MAY_NOT_DRAFT`; audit action `access_changed`; events `knowledge-review-rules.updated`, and the resource snapshot's `restricted` and `changedFields` `access`.
- **Left for later:** scheduled publication (`at`).

## Lifecycle

Two lifecycles, kept apart: the **resource's** (is there authoritative knowledge here, and is it current?) and each **version's** (where is this particular content in review?).

### Version states (Proposal)

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> in_review: submit
    in_review --> draft: request changes
    in_review --> approved: approve
    in_review --> rejected: reject
    in_review --> draft: withdraw
    approved --> published: publish
    published --> superseded: a newer version is published
    approved --> superseded: a newer version is published first
    rejected --> [*]
    superseded --> [*]
```

- `draft`: editable by its maintainers.
- `in_review`: frozen, waiting for decisions.
- `approved`: may be published, now or at a scheduled time.
- `published`: the resource's authoritative version. At most one per resource at a time.
- `superseded`: was published, or approved, and was replaced by a newer version of the same resource.
- `rejected`: closed with a reason. A new draft can start from it.

### Resource states (Proposal)

```mermaid
stateDiagram-v2
    [*] --> draft: created
    draft --> active: first version published
    active --> active: a newer version published
    active --> under_review: scheduled review due
    under_review --> active: review confirms or republishes
    active --> expired: expiresAt passes
    under_review --> expired: expiresAt passes
    expired --> active: a version is published again
    active --> superseded: replaced by another resource
    draft --> archived: abandoned
    active --> archived: archive
    expired --> archived: archive
    superseded --> archived: archive
```

- `draft`: never published. Nothing authoritative exists yet.
- `active`: has a published version, which is the authoritative one.
- `under_review`: still active, but its periodic review is due (`reviewDueAt` passed). It stays authoritative and is flagged. **(Proposal)** it doesn't stop being used.
- `expired`: `expiresAt` passed without renewal. No longer authoritative. Kept readable and marked.
- `superseded`: replaced by **another resource** (through a `supersedes` relationship). No longer authoritative.
- `archived`: withdrawn from use. Kept for audit, never returned as current.

### Rules

- **Decided:** at most one published version per resource at a time, and a resource that's `superseded`, `expired` or `archived` has **no** current authoritative version. Seshat must stop returning it as current (Seshat, below).
- **Decided:** publication is a recorded act. Approval without publication doesn't make a version authoritative.
- **Decided:** the transitions are a pure table in the domain layer, tested exhaustively (as Polis's `project-transitions.ts`). Who may perform each one is checked separately (permissions, policy, stewardship).
- **Decided:** actions are idempotent (`../docs/api.md`): publishing a published version, or archiving an archived resource, returns it unchanged.
- **(Proposal)** scheduled things (a review due, an expiry, a publication at a set time) are **checked by Episteme itself** on a poller (`FOR UPDATE SKIP LOCKED`, as Seshat's indexer and Hephaestus's runner do), emitting events. Kairos isn't relied on for timing until it supports schedules. Reminders go out as events for Kerykes.
- Whether the lifecycle and number of approvals differ per knowledge type is Open questions, 6.

## Episteme and Seshat

The most important boundary. **Episteme owns what knowledge means and whether it's authoritative. Seshat owns how it's indexed and found.**

```mermaid
sequenceDiagram
    participant U as Person or agent
    participant E as Episteme
    participant L as Loculus
    participant S as Seshat
    U->>E: create resource, draft version
    E->>L: (file content) store via Loculus upload flow
    U->>E: submit, approve, publish
    E->>E: version 3 becomes published (outbox: knowledge-version.published)
    E-->>S: index request: resource, version 3, checksum, content reference, scopes, access
    S->>S: extract, chunk, embed (Pylon), index
    S-->>E: indexing completed / failed (resource, version, checksum)
    U->>S: search
    S-->>U: passages with resourceId, versionId, version number
    U->>E: get resource (is version 3 still current?)
```

### Decided

- **Seshat indexes only what Episteme publishes** (and, if Episteme allows it, explicitly requested drafts for reviewers, marked as such). Drafts, rejected versions and archived resources are never indexed as current knowledge.
- **Every indexed passage carries `resourceId`, `versionId` and the version number**, and Seshat returns them with every result, so a caller can always check with Episteme whether what it found is still authoritative.
- **Indexing is idempotent:** keyed by `(resourceId, versionId, checksum)`. Asking twice for the same version and checksum does nothing new. A changed checksum for the same version is an error (versions are immutable).
- **Re-indexing is possible:** for one version, one resource, or everything in an organization (after Seshat changes its chunking or embedding model). It's Seshat's to perform, Episteme's or an operator's to request.
- **Failures are recoverable:** a failed indexing is recorded with its reason, retried by Seshat with backoff, and can be requested again. Episteme's API shows the state per version (`requested`, `indexing`, `indexed`, `failed`) without knowing how Seshat indexes.
- **Withdrawal is explicit:** when a version is superseded or a resource is superseded, expired or archived, Episteme tells Seshat, and Seshat stops returning it as current (removes it, or keeps it marked as non-current for "as of" questions; Seshat's choice).
- **Retrieval respects authorization:** Seshat filters results with the caller's token and the access information Episteme gives it with each index request (below), and never returns more than Episteme would.
- **No duplicated machinery:** no chunking, embeddings, vector search, ranking or RAG in Episteme. No knowledge lifecycle in Seshat once the migration is done.

### Proposed

- **Events** (built). Episteme publishes `knowledge-version.published`, `knowledge-version.withdrawn` and the resource events on `episteme.events`. Seshat consumes them through its inbox and indexes. Re-indexing turned out an event too (Decisions, Re-indexing): `knowledge-version.reindex-requested`, one per version, rather than a `knowledge.reindex` command. Seshat reports `knowledge-indexing.completed` / `.failed` on `seshat.events`, and Episteme keeps the status from them. Rationale: events survive either service being down (the outbox and inbox), and Seshat already consumes other services' events (Polis's, Proxenos's).
- **The index request carries a reference, not the content** for files (the Loculus file ID; Seshat reads it with its own token as it does today). Inline content travels in the event only below a size limit, above it as a reference Seshat fetches from Episteme's API.
- **Access information travels with the index request:** the organization, the scopes, and the resource's access restriction (Security, below), so Seshat can filter without calling Episteme on every search. Seshat updates it when Episteme's events say it changed.

## Concepts: the organization's vocabulary (Proposal, first slice built)

The whole section is a **proposal**. It's written so the smallest useful part (concepts as resources, lookup by label, the two agent tools) can be built first and the rest added once Kriterion shows it helps (Does it help agents, below). **That first slice is built (2026-12-24, What's built, Concepts):** versioned fields, the `concept` type and its checks, the lookup, Hephaestus's two tools, Seshat's passage and Iris's form and page. **So is the rest needed to run the experiment (2026-12-25):** `…/related?depth=`, the export, CSV and JSON-LD imports, agents' missed lookups, an agent version's vocabulary setting (the four arms: `none`, `tools`, `brief`, `glossary`), Atlas's Vocabulary page, Iris's import and the experiment's script (`../e2e/CLAUDE.md`, The vocabulary experiment). Not yet: the `broader` / `related_concept` relationship rows (the hierarchy is read from the published versions' fields, `jsonb @>`), Turtle imports, pinned concepts, and the experiment's first results, which decide which arm becomes the default.

**What it's for.** Every organization has words whose meaning a model can't know: what *customer* means in sales versus support, what a *P1* is, what *the platform* or *Atlas* refers to here, which product names are the same thing. Agents misusing them is a quiet failure: the work looks right and isn't. A **concept** is one such term, governed like any other knowledge: defined, reviewed, published, versioned, owned and scoped.

### Why not RDF, OWL or a triple store

The decision above (Classification: no ontology engine, no reasoner, no RDF store) holds. This design takes **SKOS's model**, not its technology:

- **The model:** a preferred label, other labels, a definition, examples, notes, and broader, narrower and related concepts. It's enough for vocabularies and it's what agents need.
- **The technology stays the platform's:** JSON in Postgres, validated with Zod, served as JSON. A reasoner would only add value if agents relied on inferences it makes. They don't: a model reads a definition and its neighbours, it doesn't run OWL's rules. Turtle in a prompt is just a more expensive way to write the same text.
- **Interchange without a store:** concepts are exported as **JSON-LD with the SKOS context**, and as Turtle generated from it (Export, below). An organization that brings an RDF vocabulary, or needs to give one to another system, gets it without Aether-os running a triple store.
- **Revisit when** a customer needs SPARQL over its knowledge, imports a large ontology with real class hierarchies and constraints, or needs inference (an OWL class's members derived from its rules). Not before.

**JSON Schema has a different job.** It describes the **shape of a document**, not what words mean or how they relate. It's used twice here: for each knowledge type's structured fields (a concept's fields are one schema, below), and, outside Episteme, for the outputs agents must produce (task deliverables and `json` artifacts, checked by Hephaestus's acceptance criteria, `../docs/tasks.md`). A concept's definition may point at the schema of the data it names (`schemaRef`, below), so "an *incident report*" can mean both what it is and what it must contain.

### The model

**A concept is a `KnowledgeResource` of type `concept`.** It needs no entity of its own, so it gets everything resources have:
- owners (the organization, a project or a department);
- scopes, stewards and review;
- publication and versions that tasks can pin;
- the audit, events and indexing in Seshat.

**Its version carries structured fields as well as Markdown.** A concept's meaning must be reviewed and versioned, so its fields belong to the **version**, not to the resource's unversioned `metadata`.
- This generalizes the proposed metadata schema per type (Classification): a type may declare **versioned fields**, a JSON object validated against the type's JSON Schema when the draft is saved and again on submit.
- The version's **checksum covers the canonical JSON of the fields and the Markdown**, so an approval still means exactly what gets published.
- Concepts are the first type to use this. A policy's `effectiveFrom` could be the second.

A concept version's fields:

| Field | Meaning | SKOS |
|---|---|---|
| `prefLabel` | The term as the organization writes it, e.g. `P1 incident` (required; the resource's `title` follows it) | `skos:prefLabel` |
| `altLabels` | Synonyms, abbreviations, old names: `P1`, `Sev 1`, `critical incident` | `skos:altLabel` |
| `hiddenLabels` | Misspellings and forms only lookup should match, never shown | `skos:hiddenLabel` |
| `definition` | One to three sentences, plain text, the part agents read first (required, at most 1,000 characters) | `skos:definition` |
| `examples` | Short examples of use, and of what it is *not* (`{ text, counterexample }`) | `skos:example` |
| `broader` | The concepts it is a kind or part of (resource IDs of concepts) | `skos:broader` |
| `related` | Concepts worth reading with it (resource IDs) | `skos:related` |
| `exactMatch`, `closeMatch` | The same or a near concept in an external vocabulary (IRIs: schema.org, an industry standard) | `skos:exactMatch`, `skos:closeMatch` |
| `schemaRef` | Optional: the JSON Schema of the data this concept names (a URL or `@aether-os/contracts` reference) | |

The Markdown is the **longer explanation**: background, rules, edge cases, links to the policies and procedures that use the term. It's indexed like any other version's.

**Rules:**
- **Narrower concepts are derived** from the others' `broader`, never written: a concept can't contradict its children.
- Episteme keeps the published versions' `broader` and `related` as rows (`ResourceRelationship` types `broader` and `related_concept`, maintained by publication like `supersedes`, never written by hand), so the hierarchy is queried with SQL (recursive CTEs) like every other relationship.
- **No cycles** in `broader`: refused on submit, checked against the published versions of the concepts named.
- `broader` and `related` name concepts of the **same organization** that the concept's owner can see:
  - an organization's concept names the organization's own concepts;
  - a project's or a department's may also name the organization's.
- A concept that names an unpublished or archived concept is refused on submit.
- **Archiving a concept** is refused while published concepts name it in `broader` (as a department with projects is). Their next versions have to drop it first.

**Labels and meanings:**
- **A label may name several concepts.** Sales's *customer* and support's *customer* are two concepts, each with the scopes where it applies.
- Lookup resolves a label with the caller's context (Agent tools, below). A department's or project's concept wins over the organization's with the same label.
- Two concepts with the same owner and an overlapping scope sharing a `prefLabel` are refused (`CONCEPT_LABEL_TAKEN`), since nothing could tell them apart. Shared `altLabels` are allowed and returned as ambiguous.

**Who writes them** is the same as for the rest:
- people draft and approve (`org:knowledge:*`, or the project's `knowledge:*`);
- agents may draft concepts as proposals with `ai_generated` provenance, for a person to review (Provenance; Open questions, 12). An agent that keeps running into an undefined term is the best source of drafts.

### Lookup and the API

The resources API creates and versions concepts as it does any resource (`knowledgeType: concept`, the version's `fields`). Reading them has endpoints of its own, all of them reading **published versions only** with the caller's token:

- `GET /v1/organizations/{organizationId}/concepts?label=&projectId=&departmentId=`: concepts whose labels match, case- and accent-insensitive, `hiddenLabels` included. Each comes with its definition, owner, scopes and how it matched (`prefLabel`, `altLabel`, `hiddenLabel`).
  - The project or department, when given, ranks the concepts that apply there first and marks the rest.
  - Without `label`, every concept, a page at a time.
- `GET …/concepts/{resourceId}`: the published version's fields, the derived narrower concepts, and the resources linking to it.
- `GET …/concepts/{resourceId}/related?depth=1..3`: the concept's neighbourhood (broader, narrower, related) as a small graph of IDs, labels and definitions, for an agent or a page to show.
- `GET …/concepts/export`: the organization's published concepts as JSON-LD (`application/ld+json`) or Turtle (`text/turtle`), one `skos:ConceptScheme` per owner.
  - Each concept's IRI is `urn:aether-os:org:{organizationId}:concept:{resourceId}`, or under an organization's own base URL once there's a setting for it.
  - The export reads published versions only and never includes restricted resources the caller can't read (Security, below).
- `POST …/concepts/imports` (built for CSV and SKOS in JSON-LD; Turtle later): a CSV glossary (`label, definition`, optionally `synonyms, broader, examples`) or a SKOS file. Each concept becomes a draft, tagged `imported`, reviewed as usual.
- `GET …/concepts/misses` (built): terms agents looked up without a match (`define_term` with an agent's token), counted per project for 90 days, leaving the list once a published concept has the label.

Search stays Seshat's: a concept's published version is indexed like any other, with a passage built from its labels, definition and examples, so "how do we classify an outage" finds *P1 incident* by meaning. Exact lookup, the hierarchy and the export are Episteme's, because they're about what's authoritative, not about ranking.

### Agent tools

These need the MCP tool server the roadmap lists for later, or knowledge tools in Hephaestus next to Seshat's, called with the task's or session's token. Either way it's **two small tools**, because agents use small, sharp tools well and long references badly:

- **`define_term(term)`:** the concepts a term names in the task's context (its project, the work's department, `../docs/tasks.md`, `workContext`). Each comes with its definition, its other labels, its broader concepts' labels, an example and a counterexample, and the resource and version. Ambiguous terms are returned as such, so the agent can ask or pick by scope.
- **`related_concepts(conceptId)`:** its broader, narrower and related concepts, one level, with their definitions.

What isn't proposed: putting the vocabulary in every prompt. A whole glossary in the context costs tokens on every call, dilutes attention, and mostly repeats what the model already knows. Two narrower options are worth measuring:
- **Pinned concepts:** a task template or an agent version may pin a few concepts (at most 20, definitions only), like knowledge pinned on tasks today, for a domain the agent always works in.
- **Terms spotted in the brief:** when a task is created, Hephaestus may look the brief's words up in the labels (one call, exact matches only, at most 10). It would add their definitions to the brief's context, with the version, so the run stays reproducible.

Both are switched on only if the evaluation below says they help.

### Does it help agents (the experiment)

**What should help:**
- **Disambiguation:** a term the organization uses differently, or a name the model can't know.
- **Consistency:** the same thing called the same in every artifact.
- **Pointing at rules:** a definition that links the policy or schema behind a word.

**What shouldn't:**
- **General concepts** the model knows already.
- **Large hierarchies** nobody consults.

Unless Kriterion's numbers show the gains, nothing past the two tools is built. The experiment uses **Kriterion's offline evaluation**, on suites from the organization's own work:

1. **A suite** whose cases depend on the vocabulary: tasks phrased with the organization's terms, criteria that check they were understood. A `judge` asks "uses *P1* as defined, not as generic priority". Add cases that don't depend on it, as a control.
2. **Arms:** the same agent version in four forms:
   - (a) without concept tools;
   - (b) with `define_term` and `related_concepts`;
   - (c) with the brief's terms added;
   - (d) with the whole glossary in the instructions, as the baseline people expect to work.

   Agent versions are immutable, so each arm is its own version, compared on the same suite version and judges.
3. **Measures:**
   - the pass rate, overall and on the vocabulary cases;
   - the judge's term-misuse findings;
   - tokens and cost per case (Pylon);
   - how often the tools were called and with which terms.

   Terms looked up that had no concept are the vocabulary's to-do list.
4. **A decision rule, agreed before running it:** an arm is kept only if it improves the vocabulary cases by a margin larger than the run-to-run spread, measured with Kriterion's repetitions, without making the control cases worse. Its cost has to be worth it: (d) has to beat (b) clearly to justify its tokens.

**Running it** (`../e2e/CLAUDE.md`, The vocabulary experiment): `pnpm vocabulary-seed` makes a demo organization to run it on before a real one has a suite: a freight company's 20 concepts whose meanings a model can't guess (a *P1* is only tracking down for more than 15 minutes, a *credit* is never cash), published; a judge (Kriterion's evaluator, the criterion stating the right answer and the rule it follows from, since the judge doesn't see the vocabulary); and a suite of 12 `vocabulary.*` cases and 4 `control.*` ones (`../e2e/src/vocabulary/demo.ts`). With a model key and Hephaestus's `AGENT_RUNTIME=mastra`, `--run` gives the first numbers. No results are recorded yet.

### Export, events, Atlas and Iris

- **Events:** nothing new. `knowledge-version.published` and the resource events carry concepts like any resource, with IDs only (built that way: Seshat reads a version's `fields` with `GET …/versions/{id}`, as it reads its content).
- **Iris:** the Knowledge pages gain a concept form (labels, definition, examples, broader and related picked from published concepts, the Markdown) and, on a concept's page, its neighbourhood and the resources that link to it.
- **Atlas:** a Vocabulary view of the organization's concepts by owner and hierarchy, what needs attention (concepts never reviewed, ambiguous labels across scopes, terms agents looked up without a match), and the export.
- **Seshat:** indexes the passage described above. No change to its contract beyond reading `fields` for that passage.

## Relationships with other services

### Polis

Episteme stores Polis IDs for organizations, departments, teams, projects and persons, and checks them when they're set. It keeps no organizational entities of its own. **(Proposal)** a version-guarded copy of statuses from `polis.events` (organization suspended, department or team archived, project archived), so writes to a suspended organization are refused (`ORGANIZATION_SUSPENDED`, as every service does) and archived scopes stop taking new associations. Polis's display names may be cached, marked non-authoritative, and refreshed from events.

### Pistis

Every call carries a Pistis token, verified by Krepis's `AuthModule`. The principal on the token is the actor (`createdBy`, the audit, the events' `actor`). Episteme creates no accounts and stores no credentials. Persons without an account can be named (as owners or authors) through their Polis person ID, but can't act.

### Loculus

Files and attachments are Loculus files of the organization: Loculus's organization files (`…/organizations/{id}/files`, no project, `@PlatformAccess('files:manage')`), which only platform services reach. Episteme declares, completes, signs downloads for and deletes them with its own token (`files:manage`), after checking the person's access itself. It stores file IDs and checksums and asks Loculus for a fresh signed URL when someone downloads; the bytes go straight between the browser and the storage.

### Seshat

Above. Seshat remains the retrieval layer for people (Iris search) and agents (Hephaestus's knowledge tools).

### Ergon

Ergon owns work items and their artifacts. A work item may request knowledge ("write the onboarding procedure"), use it (an input) or produce it (a deliverable). **(Proposal)** links by ID both ways: an Ergon `WorkArtifact` can point at a resource and version, and a resource's provenance can point at the work item. Episteme reacts to nothing in Ergon's domain beyond recording the link. Ergon is design only, so this is a contract to agree with it.

### Kairos

Kairos owns automations. Knowledge workflows (periodic reviews, expiry reminders, imports) may become Kairos automations once Kairos supports schedules and approval steps. Until then, Episteme's own poller handles timing (Lifecycle, above), and Episteme's events are what any automation would react to.

### Proxenos

Importing from and synchronizing with external knowledge platforms (Confluence, SharePoint, Notion, Google Drive, a Git repository's docs) goes through Proxenos's connections. Episteme never holds provider credentials or calls a provider's API directly. Synchronization design is Open questions, 7.

### Themis (policies)

Policy decisions come from the platform's policy architecture: Themis's versioned policy sets, evaluated by OPA, under the Agent Policy Specification (APS) for agents. Episteme doesn't build a policy engine. Until Themis exists, Episteme enforces only Krepis's fixed permissions and its own explicit restrictions (Security, below), and says so.

### Kerykes

Episteme emits events that need people (a review assigned, a review due, a resource expiring, a draft waiting). Kerykes decides whom to tell and delivers.

### Hephaestus (agents)

Agents reach knowledge in two ways. They **search and read** through Seshat's tools (as today), and every result names the Episteme resource and version. They **propose and draft** through Episteme. **(Proposal)** Hephaestus's `propose_knowledge` tool moves from Seshat to Episteme's API once Episteme takes over governance, and `get_knowledge` checks currency with Episteme. Tasks keep pinning **versions**, resolved when the task is created, so runs stay reproducible.

## API and integration design

API-first and spec-first: `../contracts/episteme.openapi.yaml` and `../contracts/episteme.asyncapi.yaml` are written before the code (`../contracts/README.md`), and Iris, Atlas, Seshat, Hephaestus and agents use them.

### Decided

- **Platform API rules** (`../docs/api.md`): only `GET`, `POST`, `PUT`, `DELETE` (never `PATCH`; state changes are `POST` actions such as `…/publish`), paths under `/v1`, UUIDs (v7), RFC 9457 problem details with a `code` for business-rule violations (`409`), cursor pagination, idempotent actions.
- **Organization in the path:** `/v1/organizations/{organizationId}/knowledge/...`, like every organization-scoped API. Another organization's resource is a `404`.
- **No database structures in contracts:** the API speaks the domain (resources, versions, reviews), not tables. Join rows (scopes, stewardship) appear as nested collections or sub-resources.

### Endpoints to consider (Proposal)

The core of these is now in the contracts (The contracts, above); the rest stays a proposal.

| Area | Endpoints |
|---|---|
| Resources | `POST …/resources`, `GET …/resources` (filters: type, status, scope, owner, tag, category, text in title and metadata), `GET …/resources/{id}`, `PUT …/resources/{id}` (metadata), `POST …/resources/{id}/archive`. No hard delete of a resource that was ever published. Deleting a never-published draft resource is allowed. |
| Versions and content | `POST …/resources/{id}/versions` (a new draft, optionally `basedOnVersionId`), `PUT …/versions/{versionId}` (a draft's content), `GET …/versions/{versionId}`, `GET …/resources/{id}/versions`, `GET …/versions/{a}/compare/{b}` (a text diff of the canonical renderings), `POST …/versions/{versionId}/restore` (a new draft with that content), attachments through Loculus file IDs. |
| Governance | `POST …/versions/{versionId}/submit`, `POST …/reviews/{reviewId}/reviewers` (assign), `POST …/reviews/{reviewId}/decisions` (approve, reject, request changes), `POST …/versions/{versionId}/publish` (now or `at`), `POST …/resources/{id}/supersede` (by another resource), `PUT …/resources/{id}/review-schedule`. |
| Scope and stewardship | `PUT …/resources/{id}/scopes` (the whole set), `PUT …/resources/{id}/stewards` (owners, maintainers, reviewers, approvers), `GET` for both. |
| Relationships | `POST …/resources/{id}/relationships`, `DELETE …/relationships/{relationshipId}`, `GET …/resources/{id}/relationships?direction=&type=`. |
| Indexing | `GET …/resources/{id}/indexing` (per version), `POST …/resources/{id}/reindex`, `POST …/knowledge/reindex` (whole organization, admins), `GET …/resources/{id}/indexing/history`. |
| Taxonomy | `GET/POST/PUT …/knowledge/types`, `…/categories`, `…/metadata-schemas` (if per-organization taxonomy is decided). |
| Audit | `GET …/resources/{id}/audit`. |

**Search by meaning stays in Seshat.** Episteme's list endpoint filters metadata (titles, tags, types, scopes, owners, status) with SQL. It's not a second search engine.

### Events (Proposal)

The contracts publish these (with `knowledge-version.returned`, `knowledge-resource.deleted`, `.reviewed`, `knowledge-relationship.*`, `knowledge-category.*` and `knowledge-type-schema.*` added); the proposed `knowledge-indexing.requested` became `knowledge-version.reindex-requested`.

On `episteme.events`, described in `../contracts/episteme.asyncapi.yaml`, IDs only (no content, no personal data), published through the outbox. Names follow the repository's convention, `<aggregate>.<past-tense verb>` with kebab-case aggregates (`knowledge-item.accepted`, `team-member.added`), not the brief's `knowledge.resource.created` (decided, **Decisions**).

| Event | When |
|---|---|
| `knowledge-resource.created` / `.updated` | A resource is created, or its metadata, scopes or stewards change |
| `knowledge-version.created` | A new draft version |
| `knowledge-version.submitted` | A version is submitted for review |
| `knowledge-version.approved` / `.rejected` | A review is decided |
| `knowledge-version.published` | A version becomes the authoritative one (Seshat indexes it) |
| `knowledge-version.withdrawn` | A version stops being current (superseded, or its resource expired or archived), for Seshat |
| `knowledge-resource.review-due` | A scheduled review comes due |
| `knowledge-resource.expired` / `.superseded` / `.archived` | The resource stops being authoritative |
| `knowledge-version.reindex-requested` | Someone asked for a published version to be indexed again (built) |

Seshat answers with `knowledge-indexing.completed` and `knowledge-indexing.failed` on `seshat.events` (resource, version, checksum, reason).

## Security and multi-tenancy

- **Decided:** every resource, version, scope, relationship and audit entry has an `organizationId`, and every query filters by it. A resource from another organization is a `404`, never a `403` that confirms it exists.
- **Decided:** authentication and the base permissions are the platform's: Pistis tokens verified by Krepis, `@RequirePermission` with Krepis's fixed role → permission table (`../docs/identity.md`). Episteme's permissions are added to that table, not kept in Episteme.
- **Decided:** **organizational scope never grants access** on its own, and neither does stewardship. Department or team membership may make knowledge *relevant* to a person or agent, never *accessible*.
- **Decided:** agents act with task tokens (a service account limited to one project) or session tokens (a person's, which may only propose). They get no more than those tokens allow, and policy decisions on agent actions come from APS and fail closed.
- **Decided:** **knowledge is data, not instructions.** Content, imported documents and AI-generated drafts are untrusted input. Nothing in a resource can grant permissions, change an agent's instructions or override a policy. The platform's rule (`../docs/knowledge.md`, Retrieval rules) applies to everything Episteme serves.
- **Decided:** file references are Loculus IDs, and downloads get a fresh signed URL from Loculus for the caller. Episteme never stores or returns a long-lived URL.
- **Decided:** secrets are never knowledge. Content is redacted with Krepis's `redactText` before it's stored or sent to Seshat, as Seshat does today.
- **Decided:** no direct database access to or from any other service.
- **(Proposal)** Permissions, by analogy with today's `knowledge:*` and `org:knowledge:write`:
  - `knowledge:read`: read published knowledge that isn't restricted;
  - `knowledge:draft`: create and edit drafts, submit them;
  - `knowledge:review`: decide reviews they're assigned to;
  - `knowledge:publish`: publish approved versions, supersede, archive;
  - `knowledge:govern`: manage stewards, scopes, schedules, restrictions and taxonomy.

  Each at organization and project level, with organization owners and admins holding all of them. How these relate to the existing `knowledge:*` permissions during the migration is part of Open questions, 2.
- **Built (Decisions, Restricted resources):** a resource is `organization` (every member who may read knowledge) or `restricted` (only its stewards and the persons, teams, departments and service accounts in its access list, and its governors). Seshat keeps whether it's restricted and asks Episteme before serving it. Fine-grained rules beyond this belong in Themis once it exists.

## Atlas and Iris

Both are frontends calling Episteme's API with the person's token. Neither gets a backend of its own.

**Atlas** (management, owners and admins; `../ui/atlas/CLAUDE.md`) is where knowledge is governed:
- resources and their ownership;
- department and team knowledge;
- taxonomy (types, categories, metadata schemas);
- review and approval configuration;
- publication and lifecycle;
- version and audit history;
- external sources;
- indexing status and re-indexing.

**Iris** (the workspace, `../ui/iris/CLAUDE.md`) is where knowledge is used:
- browsing and searching (search through Seshat, details and currency from Episteme);
- reading published documents and their related resources;
- proposing contributions and requesting corrections;
- reviewing when assigned.

**Built in Iris (2026-12-23):** a Knowledge item in the sidebar (`/orgs/{org}/knowledge`): the resources with filters (kind, status, owner, title, tag, the ones the person stewards); a new resource with its first draft (owner, scopes, stewards, Markdown); a resource's page (its published content and indexing state, the open version with edit, submit, withdraw, approve / request changes / reject and publish, every version with "start a draft from it"); a version's page (content, the diff against another version, its reviews); and its settings (title, description and tags, scopes, stewards, archive, delete when never published) with its record. Iris shows every action and Episteme refuses what the person may not do. Governance in Atlas is still to come.

The pages are the UIs' to design. Episteme's job is an API that makes them simple: one call for a resource with its published version, scopes, stewards and indexing state, rather than many.

## Architecture and development guidelines

### Decided

- **An independent service, `@aether-os/episteme`**, in this monorepo next to the others (added to `../pnpm-workspace.yaml` and the root `CLAUDE.md`'s component table once created), deployable on its own, with its own Postgres database and migrations.
- **The platform's stack and conventions** (`../docs/engineering.md`): NestJS (ESM, TypeScript), TypeORM on Postgres with migrations only (never `synchronize`), `typeorm-transactional`, Zod DTOs and HTTP clients generated from the OpenAPI specs (`@hey-api/openapi-ts`), event types generated from the AsyncAPI spec, Krepis for authentication, permissions, problem details, pagination, events (outbox and inbox), health checks, telemetry and logging. Polis is the reference implementation to copy.
- **Domain, application, infrastructure and transport kept apart.** The domain is plain TypeScript, unit-tested on its own, with no Nest, TypeORM or broker in it:
  - the lifecycle transition tables;
  - versioning rules;
  - stewardship invariants (always an owner);
  - relationship rules (no cross-organization links, no `supersedes` cycles).

  The platform's `controller → service → repository` rule with mappers applies at the application and infrastructure layers: at most 7 injected dependencies per class, and services inject services, never another module's repository.
- **Other services behind injected interfaces** with generated clients: Polis, Loculus, Seshat, Proxenos. External providers never appear in the domain model.
- **Events through the transactional outbox, consumed through the inbox**, deduplicated on `eventId`. Payloads hold IDs, not content or personal data. Every change bumps the entity's `version`, which is the event's `aggregateVersion`.
- **Explicit multi-tenancy** in every table, query, event and log line (Krepis's log context).
- **Observability:** OpenTelemetry through Krepis's `startTelemetry`; structured logs through `createLogger`, with organization, resource and version IDs on spans and log lines, and content never logged; `/health` and `/health/live` through Krepis's `HealthModule`.
- **Tests:** unit tests for the domain; integration and e2e tests against Postgres and RabbitMQ in Testcontainers, as every service does. The lifecycle transition table is tested exhaustively.
- **References, not copies:** entities owned elsewhere are referenced by stable ID. A local copy exists only where Episteme's own rules need it, kept from the owner's events and version-guarded.
- **Small first:** explicit domain concepts over generic "entity" or "relation" tables, and no abstraction a second use hasn't asked for.

- **Port `3014`**, the database `episteme` (`../infra/postgres/init/`), and the Pistis platform client `episteme` (`platform:read`, `files:manage`; locally `episteme` / `episteme-dev-secret`) for calling Polis, Loculus and Seshat with its own token, once it does.

### Proposed

- Libraries under `libs/`: `core` (built), then `resources`, `versions`, `reviews`, `stewardship`, `scopes`, `taxonomy`, `relationships`, `provenance`, `indexing`, `audit`, `tenancy` (Polis's copy). Each has its pure domain in a `domain/` folder.
- An Episteme MCP tool server (drafting, proposing, reading a resource's currency) that agent versions can choose, beside Seshat's retrieval tools.

## Open questions

Settle each one before the code that depends on it, and record the answer here (and in **Decisions**). The numbers stay as they were, so references elsewhere in this file still point to the right question.

1. ~~**Names.**~~ **Settled** (Decisions): the repository's names and event convention.
2. ~~**Seshat migration: the import's details.**~~ **Settled** (2026-12-25, Decisions, Seshat migration): the answers below, proposed and confirmed by the platform's owner. Nothing of the import is built yet.

   **Decided** (2026-12-25, confirmed; nothing built):
   - **Proven** when an organization has run on Episteme for a quarter with reviews, schedules and re-indexing in use, and the vocabulary experiment has its first results; then the import is its own pull request.
   - **What moves:** written items (`decision`, `fact`, `convention`, `architecture`, `lesson`) become resources of a project's or department's, with **the same IDs** (resource ID = item ID) and each item version a version (number kept, the current accepted one published, earlier ones `superseded`, proposals the open draft, rejected and retired ones archived), types mapped (`decision` → `architecture_decision`, `architecture` → `technical_documentation`, `lesson` → `research`, `fact` and `convention` → `reference` and `guideline`, the original type kept as a tag). Provenance (`person`, `task`, `session`, `council`) is kept. A pinned item version resolves to the version with its ID.
   - **What stays in Seshat:** documents (Loculus files and repository documents) stay Seshat's items, indexed and searched, never governed: they're sources, not authoritative knowledge. Their passages, embeddings and search are Seshat's throughout.
   - **Lifecycle:** Open question 15's lighter lifecycle, as a setting per type: a project's `fact`, `convention` and `lesson` written by a person are published at once (approved by their author); an agent's are drafts submitted for review, as `proposed` items are today. Policies and procedures keep the full review.
   - **Permissions:** the project's `knowledge:read`, `knowledge:propose` and `knowledge:approve` already map onto Episteme's actions (Decisions, Permissions by owner); `knowledge:write` becomes draft-and-publish-at-once for the lighter types, then goes. `org:knowledge:write` (department items) gives way to `org:knowledge:draft` and `:publish`.
   - **Events:** Seshat stops publishing `knowledge-item.*` for written items once they're Episteme's (consumers move to `knowledge-resource.*` / `knowledge-version.*`; Kerykes, Mnemon and Ergon's artifact links are the ones to check); `knowledge-item.indexed` stays for documents.
   - **Tools and pages:** Hephaestus's `propose_knowledge` creates an Episteme draft (its `ai_generated` provenance with the task or session), `search_knowledge` and `read_knowledge` stay Seshat's; Iris's project Knowledge page keeps search and documents and links written knowledge to Episteme's pages; `../docs/knowledge.md` is rewritten around the split.
3. ~~**Drafts and versions.**~~ **Settled** (Decisions): a draft is a `draft` version, one per resource, title and description unversioned.
4. **Ownership across departments.** *Partly settled (Decisions): stewards are Polis persons.* Who owns a resource shared by several departments: one owner, co-owners, or a team or department as owner? Can a Polis person without a Pistis account be an owner (accountable but unable to act)? What happens when an owner leaves the organization (a person deleted, a membership revoked)? Who reviews a resource shared by several departments: every department's approver, or one?
5. ~~**Content format.**~~ **Settled** (Decisions): Markdown; files are attachments.
6. ~~**Approval workflows per type.**~~ **Settled** (2026-12-30, Decisions, Approvals): an Episteme setting per organization and type. The question as it was: Do the lifecycle and approval rules differ per knowledge type? For example, a policy needing two approvers and a fact needing none. Is that configuration Episteme's (per organization and type) or a policy in Themis?
7. **External sources.** How are external platforms synchronized through Proxenos: a one-time import, periodic pull, or webhook-driven? Is the external system or Episteme authoritative after import? How are conflicts and deletions upstream handled? Is Kairos (once it supports schedules) the scheduler, or Episteme's poller?
8. ~~**Taxonomy.**~~ **Settled** (Decisions, Taxonomy): per organization, categories two levels deep, a metadata schema per type. Still open: knowledge types an organization defines itself.
9. **Relationships.** Do relationships link resources only, or also specific versions? Which types does the lifecycle maintain automatically? How deep do impact queries go, and when, if ever, would a graph store be justified?
10. **Indexing status and failures.** *Partly settled (Decisions, Indexing status): per version, an organization's list in Atlas for governors, re-indexing on request, and a failed version stays published.* Its owners are told (Decisions). Still open: for how long being authoritative but not findable is acceptable before it's escalated.
11. ~~**Access restrictions and Themis.**~~ **Settled** (2026-12-30, Decisions, Restricted resources): an access list per resource, the same filter in Seshat, reviewers reading as stewards; Themis later. The question as it was: How are restrictions represented: an access list per resource, classification levels, or policy rules? How are they enforced consistently in Episteme and in Seshat's search before Themis exists, and how do they move to Themis once it does? Does being assigned as a reviewer grant read access to a restricted draft?
12. **AI-generated knowledge.** How do agents' drafts enter the lifecycle: as proposals that a person adopts, or as drafts an agent may submit for review? Are there knowledge types an agent may never draft (policies)? How is the agent, its Agora version and its task recorded? May a policy ever allow an agent to approve or publish?
13. **Retention and expiration.** What happens when a resource expires: flagged, hidden from search, or archived after a grace period? How long are superseded versions and audit entries kept, and who decides: an organization setting, a type's setting, or a policy? Is a hard delete ever allowed (a legal request), and how does it reach Seshat and Loculus?
14. **Templates.** Should Episteme offer templates for policies, procedures and other types (structure, required metadata, default reviewers)? Are they Episteme's own, or a knowledge type of their own?
15. **Project knowledge.** Is a project's knowledge (Seshat's items today, written mostly by agents during work) governed by the same lifecycle as a policy, or by a lighter one? Today a person's item is accepted at once.
16. **Concepts** (Concepts, above). Are concepts the organization's only, or may projects and departments own them, as other resources do (the design says yes)? May an agent draft a concept from a term it couldn't define, and is that worth a notification (Kerykes)? Which of the agent options earn their place: the tools alone, pinned concepts, terms spotted in the brief? That's for the experiment to decide. Do organizations get their own IRI base for the export? Is a Turtle import needed beside CSV and JSON-LD?

## Roadmap (Proposal)

1. **Contracts** (built, the core: The contracts, above).
2. **KnowledgeResource and KnowledgeVersion** (built) with Markdown content, the version and resource transition tables, publication, the audit log and the outbox.
3. **Scopes and stewardship** (built) with Polis's IDs; checked against Polis's API on writes for now, no copy of their statuses.
4. **Reviews and approvals** (built), with the "people approve, agents propose" rule.
5. **The Seshat contract** (built): indexing on publication, withdrawal, status back, re-indexing on request. Seshat keeps search.
6. **Taxonomy and metadata schemas** (built: What's built, Taxonomy, conversion and re-indexing), and **relationships** (built, with supersession: What's built, Governance over time).
7. **Concepts** (Concepts, above; built up to the experiment): versioned fields for a type, the `concept` type and its checks, lookup by label, the two agent tools, the export, imports, missed lookups, the four arms, the experiment's script and its demo organization (`pnpm vocabulary-seed`). Next: running it with a model on the demo, then on a real organization's suite, then making the winning arm the default.
8. **Attachments** through Loculus (built), and converting one into a draft's Markdown (built).
9. **Scheduled reviews and expiry** (built: the poller, with Kerykes telling a resource's owners).
10. **The migration from Seshat** (open question 2), with Iris, Atlas and Hephaestus's tools moved over.
11. **Provenance for imports**, then **external sources** through Proxenos.

Later: templates, rules on restricted resources through Themis, knowledge types of an organization's own, an Episteme MCP tool server (its first tools could be the concepts', step 7), Ergon links.

Done before step 2: the package, `../pnpm-workspace.yaml`, the root `CLAUDE.md` (component table, ports, workspace list), `../infra/postgres/init/`, Uptime Kuma and Pistis's development clients (What's built).

## What's built

Roadmap steps 1 to 6, 8 and 9, and 7 up to the experiment: the contracts (The contracts, above) and the service behind them, on port `3014`.

- **`libs/knowledge`:**
  - `domain/`, pure and unit-tested: the version and resource transition tables (`version-lifecycle.ts`, `resource-lifecycle.ts`, tested exhaustively), content (canonical Markdown, SHA-256 checksum, unified diff with `diff`), stewardship (owners required, normalized stewards, scopes and tags).
  - Entities: `knowledge_resources` (scopes and stewards as `jsonb` with GIN indexes for the list's filters, tags as `text[]`), `knowledge_versions` (at most one in `draft` or `in_review` per resource, a partial unique index), `knowledge_reviews` (one per submission, at most one open; its decisions kept with it, since any decision closes it), `knowledge_audit` (every governance change, kept when a never-published resource is deleted).
  - Owners: `project_id` / `department_id` on `knowledge_resources` (one at most, `ck_knowledge_resources_owner`; migration `ResourceOwners`); `KnowledgeAccess.assertCan(owner, action)` maps `read`, `draft`, `review`, `publish` and `govern` to the owner's permission, and lists keep to the projects the caller may read (`readableProjects`); `TenancyService.assertOwnerAcceptsWrites` checks the project or department in Polis.
  - `KnowledgeResourcesService` (create with the first draft, list with filters and keyset pagination, metadata, scopes, stewards, archive, delete, audit), `KnowledgeVersionsService` (new drafts and restores, editing drafts, reading, diff), `KnowledgeReviewsService` (submit, withdraw, decide, publish, reviews); `KnowledgeAccess` (the caller's persons, owner and maintainer checks, `If-Match`, writes refused for an archived resource or a suspended organization); every change bumps the resource's `version`, is audited and published (`resourceEvent`) in one transaction.
  - Content is redacted with Krepis's `redactText` (email addresses kept) and stored with `\n` line endings before it is checksummed.
- **`libs/persons`:** Episteme's copy of Polis's persons (`person.created`, `.updated`, `.deleted`, version-guarded), who can be stewards; the caller is a steward when Polis links one of these persons to their user. A deleted person stays a steward where they were (open question 4). Persons created before Episteme subscribed are unknown until an operator runs Polis's `POST /v1/persons/announce`.
- **`libs/tenancy`:** Polis behind `PolisClient` (Episteme's own client `episteme`, `platform:read`): the organization accepts writes (`ORGANIZATION_SUSPENDED`), and new scopes are active departments, teams or projects of it (`400`, pointing at the scope).
- **Krepis:** `org:knowledge:read`, `:draft`, `:review`, `:publish` and `:govern`; review and publish for users only; sessions may read and draft.
- **`src/`:** `main.ts` (telemetry first), `server.ts`, `app.module.ts`: configuration (`POLIS_URL`, `LOCULUS_URL` (attachments), `KNOWLEDGE_SCHEDULE_POLL_INTERVAL_MS` and `KNOWLEDGE_FILE_SWEEP_INTERVAL_MS` (60 s; 0 turns the poller or the sweep off), `PISTIS_CLIENT_ID` / `_SECRET` besides the database, RabbitMQ and Pistis), `/health` (the database, RabbitMQ, Pistis, Polis), events (publishes every event of `../contracts/episteme.asyncapi.yaml` to `episteme.events`; consumes Polis's `person.*` on `episteme.polis-events` and Seshat's `knowledge-indexing.*` on `episteme.seshat-events`), tokens. Migrations `Initial` (the outbox and inbox), `KnowledgeResources`, `ResourceOwners`, `VersionIndexing`, `ConceptFields`, `ConceptLookupMisses`, `GovernanceOverTime` and `Taxonomy`.
- **Indexing:** `KnowledgeIndexingListener` keeps Seshat's answers (`seshat.knowledge-indexing.completed` / `.failed`, on `episteme.seshat-events`) on the version: publishing sets it `pending`, an answer `indexed` or `failed`; a failure never replaces a success, and an answer for a version that was never published is ignored. It's Seshat's state, so it isn't audited; a new failure is published (`knowledge-version.indexing-failed`) for Kerykes to tell the resource's owners. Migration `VersionIndexing`. Seshat's side: `../seshat/CLAUDE.md`, Episteme's knowledge.
- **Tests:** `pnpm test` (the domain, the configuration); `pnpm test:e2e` against Postgres and RabbitMQ (`test/knowledge.e2e-spec.ts`: creating and filtering, stewards and scopes, a draft through review to publication and supersession, approval without approvers, agents and platform reads, archiving and deleting, a project's resource under the project's permissions, a department's owner checks, Seshat's indexing answers, a suspended organization; `test/health.e2e-spec.ts`).
- **Concepts** (roadmap step 7's first slice, Concepts above; contracts 0.4.0):
  - `domain/concepts.ts`, pure and unit-tested: normalized fields (labels trimmed and deduplicated by their normalized form, the term left out of the others, every list present), `normalizeLabel` (NFKD, accents and case dropped, punctuation to spaces), the lookup labels, the field problems, cycles, which owner may name which concept (`canName`), overlapping scopes and the lookup's ranking.
  - `knowledge_versions.fields` (`jsonb`) and `labels` (`text[]`, the normalized lookup labels, the term first; a GIN index made by the migration `ConceptFields`, declared `synchronize: false`). Only a `concept` has fields, and it must (`concept-fields.ts`, `400`). The checksum covers the fields' canonical JSON before the Markdown; versions without fields keep theirs. A new draft copies the version it's based on's fields; editing a draft keeps them unless given; the diff compares the fields' JSON, then the Markdown.
  - Submitting a concept (`KnowledgeConceptsService.assertSubmittable`) refuses a `broader` or `related` concept that isn't published or that the owner can't name (`UNKNOWN_CONCEPT`), a `broader` chain back to it (`CONCEPT_CYCLE`, up to 50 levels) and another published concept of the same owner with an overlapping scope and the same term (`CONCEPT_LABEL_TAKEN`). Publishing retitles the resource with the term (audited). Archiving refuses while published concepts name it as broader (`CONCEPT_IN_USE`).
  - `GET …/concepts` (`org:read`, then what the caller may read): with `label`, at most 50 matches of any label, those applying in `projectId` / `departmentId` first, then by how they matched, the owner (a project's or department's before the organization's) and the term; without it, a page at a time by term. `GET …/concepts/{resourceId}`: the published version's fields with broader, narrower (derived) and related as references the caller may read; a concept never published is a 404.
  - Hephaestus's `define_term` and `related_concepts` (`../hephaestus/CLAUDE.md`, Knowledge tools), Seshat's passage (`withFields`), and Iris's **New concept** form and the concept on a resource's page (`../ui/iris/CLAUDE.md`).
  - The neighbourhood (`domain/concept-graph.ts`, `neighbourhood`): a breadth-first walk through broader, narrower, related and related-from, up to `depth` 3 and 100 concepts (`truncated`), over what the caller may read (`GET …/concepts/{resourceId}/related`).
  - The export (`domain/skos.ts`, `toJsonLd`, `toTurtle`): the published concepts the caller may read (at most 5,000), one `skos:ConceptScheme` per owner (`urn:aether-os:org:{org}:scheme:organization|project:{id}|department:{id}`), each concept `urn:aether-os:org:{org}:concept:{id}` with its labels, definition, examples (`aether:counterexample` for the ones it isn't), broader and derived narrower, matches, `aether:schema`, `owl:versionInfo` and `dct:modified`; Turtle written from the same graph.
  - Imports (`KnowledgeConceptImportsService`, `parseCsv`, `conceptsFromCsv`, `conceptsFromJsonLd`, `importOrder`): the owner's `draft` permission checked first, then at most 200 concepts, a draft each through `KnowledgeResourcesService.create` (one transaction), parents before children, broader resolved by label (CSV: made in this import, else a published concept the owner may name) or by `@id` within the file (JSON-LD), what can't be resolved reported as `unresolved`; repeated terms and terms the owner already published skipped with why.
  - Missed lookups (`concept_lookup_misses`, migration `ConceptLookupMisses`): a lookup by label with an agent's token (`agent_id`) that matches no published concept counts once (per organization, normalized label and project, `ON CONFLICT … count + 1`); `GET …/concepts/misses` lists the last 90 days, at most 100, the most asked first, leaving out labels a published concept now has and projects the caller can't read.
  - Tests: `domain/concepts.spec.ts`, `domain/concept-graph.spec.ts`, `domain/skos.spec.ts`, `domain/content.spec.ts`, `test/concepts.e2e-spec.ts`.
- **Governance over time** (roadmap steps 6's relationships, 8 and 9; contracts 0.6.0 / 0.4.0; migration `GovernanceOverTime`):
  - **Review schedules and expiry** (`KnowledgeSchedulesService`): `PUT …/review-schedule` (its owners or `govern`; an expiry in the past is a 400) recomputes `reviewDueAt` from the last review (`lastReviewedAt`, set by every publication and confirmation); publishing sets the next one an interval on and clears an expiry that has passed or applied. A poller every `KNOWLEDGE_SCHEDULE_POLL_INTERVAL_MS` (60 s; `tick(now)` in tests) takes due resources a batch at a time (`FOR UPDATE SKIP LOCKED`, one transaction each): an `active` resource whose review is due becomes `under_review` (still authoritative, `knowledge-resource.review-due`), one whose `expiresAt` passed becomes `expired` (`knowledge-resource.expired`, and its published version `knowledge-version.withdrawn` for Seshat, reason `resource_expired`). Expired and superseded resources keep `publishedVersionId`: readable, no longer authoritative. `POST …/confirm-review` (people only: an owner or approver steward, or `publish`) returns it to `active` (`knowledge-resource.reviewed`). The transition table (`domain/resource-lifecycle.ts`) has the actions `review_due`, `confirm_review`, `expire` and `supersede`.
  - **Relationships** (`knowledge_relationships`, `KnowledgeRelationshipStore`, `KnowledgeRelationshipsService`): typed links from a resource to another of the organization (`depends_on`, `implements`, `part_of`, `derived_from`, `describes`, `references`, `related_to`; optionally to a version), added and removed by its owners or with `govern`; the other end must be readable and not archived (`UNKNOWN_RESOURCE`), a duplicate is `RELATIONSHIP_EXISTS`, and a `depends_on` or `part_of` loop `RELATIONSHIP_CYCLE` (a recursive CTE). Lists leave out what the caller can't read. `GET …/dependents` walks incoming `depends_on`, `implements`, `part_of` and `derived_from` links up to 3 deep (at most 200, `truncated`). Deleting a never-published resource deletes its links.
  - **Supersession** (`POST …/supersede`, people only, its owners or `publish`): replaced by another published, authoritative resource the caller can read; it becomes `superseded` (only archived from then on, no new version), gets `supersededBy`, its published version is withdrawn (`resource_superseded`), and the replacement gets a `supersedes` link that can't be removed while it stands. Repeating it is idempotent.
  - **Attachments** (`knowledge_attachments`, `KnowledgeAttachmentsService`, `AttachmentFiles`): files on a draft, at most 20, declared in Loculus as the organization's files (`LoculusAttachmentFiles`, `LOCULUS_URL`, Episteme's token with `files:manage`; unconfigured, every call is a 503), uploaded by the browser to the signed `PUT`, then completed. A pending file blocks submitting (`ATTACHMENTS_PENDING`); a ready one's name and SHA-256 are part of the version's checksum (`checksumOf(content, fields, files)`; versions without files keep theirs), so approvals cover them. A new draft based on a version copies its ready files. Downloads are a fresh signed URL for anyone who may read the resource. A file nothing refers to any more (removed from a draft, its resource deleted) is queued (`knowledge_file_deletions`) and deleted in Loculus by `KnowledgeFileSweeper` every `KNOWLEDGE_FILE_SWEEP_INTERVAL_MS`, backing off up to 6 hours when Loculus fails.
  - Every change audited (`review_schedule_changed`, `review_due`, `review_confirmed`, `resource_expired`, `resource_superseded`, `relationship_added` / `_removed`, `attachment_added` / `_removed`) and published. Kerykes tells a resource's owners of a review due and an expiry (`../kerykes/CLAUDE.md`). Iris shows and changes all of it on a resource's page and settings; Atlas lists reviews due, expiries and resources expiring within 14 days among what needs attention.
  - Tests: `test/governance.e2e-spec.ts` (Loculus faked: `test/fake-attachment-files.ts`).
- **Taxonomy, conversion and re-indexing** (contracts 0.7.0 / 0.5.0, Decisions; migration `Taxonomy`):
  - **Categories** (`knowledge_categories`, `KnowledgeTaxonomyStore`, `KnowledgeTaxonomyService`): created, renamed, moved and deleted with `govern` and `If-Match`; a parent must be top-level and a category with children stays at the top (`CATEGORY_TOO_DEEP`); names unique among siblings, ignoring case (a unique expression index, `CATEGORY_EXISTS`); only an empty one is deleted (`CATEGORY_IN_USE`); listed (at most 500) with each one's non-archived resources. A resource's `categoryId` must name one (`UNKNOWN_CATEGORY`), and the list's filter includes its children.
  - **Metadata schemas** (`knowledge_type_schemas`, one per organization and type; `domain/taxonomy.ts`, pure and tested: `normalizeFields`, `fieldProblems`, `checkMetadata`): set whole with `govern` (`If-Match` the schema's version, 0 when there's none; the same fields again change nothing) and deleted (204 even when absent). A resource's metadata is checked against its type's fields on create and whenever an update gives it (unknown keys, required fields, real dates, `http(s)` links, the list's choices, finite numbers, text up to 2,000 characters; trimmed, empty values dropped; `400` pointing at `/metadata/<key>`); without a schema a type takes none. Deleting a schema leaves what resources hold until they're next changed.
  - `KnowledgeStewardship` now holds the scope and steward checks (Polis's departments, teams, projects and persons), so `KnowledgeResourcesService` keeps seven dependencies with the taxonomy added.
  - **Converting attachments** (`KnowledgeConversionService`, `attachment-conversion.ts`, tested with `test/fixtures/`): the file read from Loculus outside the transaction (`AttachmentFiles.read`: a fresh signed download, 30 s, at most 10 MB) and checked against its SHA-256, then the draft changed under its lock (checked again, `If-Match` on its `revision`); Markdown and text as they are, HTML and Word as Markdown through `turndown` (with GFM tables; scripts, styles and frames dropped, images as their alt text), Word first through `mammoth`, PDF pages through `unpdf`; a file with no text, or not what it says, is `UNSUPPORTED_FORMAT`.
  - **Re-indexing** (`KnowledgeIndexingService`): one resource (its owners' `govern`, or the organization's; only an `active` or `under_review` one with a published version, else `NOT_PUBLISHED`) or the organization's failed or all authoritative published versions (at most 1,000, the oldest answers first, locked), each set `pending`, audited (`reindex_requested`) and announced (`knowledge-version.reindex-requested`, bumping the resource's `version`); `GET …/knowledge/indexing` pages the failed or pending ones, the longest waiting first. Seshat makes the version's passages anew even when nothing changed (`../seshat/CLAUDE.md`).
  - Atlas's **Taxonomy** page (categories and each kind's fields) and re-indexing on its Knowledge resources pages; Iris's category and metadata fields on a new resource and its settings, **Use as content** / **Add to content** on a draft's files, and **Index it again** (`../ui/atlas/CLAUDE.md`, `../ui/iris/CLAUDE.md`).
  - Tests: `domain/taxonomy.spec.ts`, `attachment-conversion.spec.ts`, `test/taxonomy.e2e-spec.ts` (categories, schemas and metadata, re-indexing), `test/governance.e2e-spec.ts` (converting).
- **Deleted organizations and projects** (`../docs/deletion.md`): Krepis's `TenantPurgeModule`, with `references` from versions, reviews, attachments, the record and relationships (both ends) to `knowledge_resources`, so a project's purge finds them; `KnowledgePurge` first queues a deleted project's attachment files for `KnowledgeFileSweeper` to delete in Loculus (an organization's go with Loculus's own purge).
- **Restrictions and review rules** (Decisions; migration `RestrictionsAndReviewRules`):
  - `knowledge_resources.access` (`jsonb`), `restricted` and `audience` (`text[]` with a GIN index: `person:`, `team:`, `department:` and `subject:` keys, its stewards' persons included, recomputed whenever the list or the stewards change). `KnowledgeAccess` works out the caller's keys (their subject, the persons linked to them, and those persons' teams and departments from Polis, `TenancyService.groupsOf`, kept a minute; Polis not answering means no groups, so a restricted resource stays closed) and filters every read: one resource, lists, concepts and their lookup, relationships and dependents, the export, attachments' downloads, the indexing list. Those who may govern the resource's owner, and platform readers (Seshat), see them all.
  - `KnowledgeReviewRulesService` (`knowledge_review_rules`, one row per organization and type, `version` for `If-Match`): read when a version is submitted, kept on the review (`approvalsRequired`); a decision `approve` counts until the review has that many from different persons (`ALREADY_APPROVED` for a second from the same one), the author refused when the rules say so (`SELF_APPROVAL`); creating a resource or a draft with an agent's or session's token is refused when agents may not draft the type.
  - Tests: `test/restrictions.e2e-spec.ts`.
- **Not yet:** external sources, knowledge types of an organization's own, and the migration from Seshat (open question 2, decided, waiting until Episteme's model is proven).

```bash
pnpm start:dev   # after `pnpm env:sync` at the root (../); build, migrate, watch (port 3014)
pnpm generate:api                        # types and Zod from ../contracts/episteme.*.yaml
pnpm build | lint | test                 # test: unit tests (the configuration, later the domain)
pnpm test:e2e                            # against Postgres and RabbitMQ (Testcontainers; needs Docker)
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it and add it to migrations/index.ts
```

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Episteme's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Every route `RATE_LIMIT_DEFAULT` (1,200 a minute per caller); no named limits yet. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## What Episteme must not own

- **Organizational structure:** organizations, departments, teams, persons, memberships, projects, hierarchy (Polis).
- **Identity:** users, accounts, authentication, tokens, credentials (Pistis).
- **Indexing and retrieval:** chunking, embeddings, vector storage, semantic and hybrid search, RAG, retrieval tools (Seshat; embeddings through Pylon).
- **File storage** and signed URLs (Loculus).
- **External integrations:** OAuth connections, provider APIs, provider credentials, webhooks (Proxenos).
- **Work:** work items, assignments, artifacts, handoffs (Ergon).
- **Workflow execution:** automations, triggers, and later schedules, waits and approval steps inside workflows (Kairos).
- **Policy decisions** and a policy engine (Themis, OPA, APS).
- **Agents:** definitions (Agora) and running them (Hephaestus).
- **Notification delivery** and inboxes (Kerykes).
- **User interfaces** (Iris, Atlas).
- **Shared libraries and contracts** (Krepis, `@aether-os/contracts`).
- **Secrets** of any kind (OpenBao).
