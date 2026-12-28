# What's missing

A review of the whole repository (services, UIs, contracts, infrastructure, design documents): what isn't built yet, ordered by what blocks Aether-os most. It replaces nothing: each item points to the document that owns it. Keep it current: strike items as they're built, and add new ones.

Reviewed on 2026-12-04, on the branch that added Initium, policy checks and the Faber and invitations designs.

## 1. Running it anywhere but a laptop

Nothing can be deployed today. Every item here blocks a first production environment.

| Missing | Where it's designed | Notes |
|---|---|---|
| ~~**Container images**~~ | `../CLAUDE.md` (Container images) | Done (2026-12-04): a Dockerfile per service, Iris, Atlas and Echo, and an all-in-one image at the root. Built in CI since 2026-12-04, pushed to ghcr.io from `main`. `faber image` writes the NestJS services' (2026-12-05). Not yet: release tags. |
| **Faber itself**: a first deployment, the Collector, Echo | `../faber/CLAUDE.md` (Roadmap) | `init`, `check`, `list`, `image`, `generate` and `diff` work (2026-12-05), with the components and two targets chosen when generating (`docker`, `kubernetes`; Helm and the operators optional), tested under Pulumi's mocks, `deploy/` holding the platform and every service, Iris and Atlas (roadmap step 4: Pistis's clients from the descriptors, the shared OPA, RustFS for Loculus as a Proposal), and `faber check` in CI. Nothing has run `pulumi up` yet. Its open questions (OpenBao access per service, Loculus's storage, routes, unverified versions and OPA configuration, OPA without TLS, the Collector, Echo, Docker's secrets in Pulumi's state) are listed there. |
| ~~**`faber.yaml` per service**~~ | `../faber/CLAUDE.md` (The descriptor) | Done for the NestJS services (2026-12-05), written by `faber init` and reviewed, and for Iris and Atlas (by hand); Echo has none yet (`../faber/CLAUDE.md`, open question 15). |
| **Production secrets** | `engineering.md`, `../faber/CLAUDE.md` (Bootstrapping OpenBao) | Krepis has a `SecretStore` on OpenBao, used for tenants' secrets (Pylon's keys, Proxenos's GitHub App, Hephaestus's tool credentials). The NestJS services load their own secrets (`PISTIS_CLIENT_SECRET` and the rest of `secrets`) from OpenBao when they start (Krepis's `loadOwnSecrets`, 2026-12-05), signing in with their service account on Kubernetes or their own token on Docker; Faber's targets pass only paths. Not yet: Iris's and Atlas's secrets (still given by the target), the database and RabbitMQ passwords (in their URLs, made by the deployment), each service's policy for tenants' paths (by hand in `BOOTSTRAP.md`), and a token that outlives its maximum TTL (the service must restart). |
| **Production sandboxes** for Hephaestus | `../CLAUDE.md` (step 6), `../hephaestus/CLAUDE.md` (Sandboxes) | Built (2026-12-20): `SANDBOX_DRIVER=docker-sandboxes`, Docker Sandboxes' microVMs (Docker Cloud Sandboxes or the local `sbx` daemon) through Docker's experimental HTTP API, failing closed unless the account's network policy denies by default. Not yet: tried against a live account, kits of our own for `infra/sandbox/*` (the images are kits with this driver), background processes in the agent's shell, Faber's targets setting it up. |
| **Backups and restore** of the Postgres databases and of Loculus's storage | not designed | CloudNativePG can do it; nothing says how often, where, or how a restore is tested. |
| **A release process** | decided: none in the repository (`../faber/CLAUDE.md`) | Still needs to exist somewhere: image tags, migration order, rollbacks. |
| **A test of the whole flow** | `../e2e/CLAUDE.md` | Built (2026-12-10): `@aether-os/e2e` signs in, creates an organization, a department, a person, a team, a project, an agent and a service account, and follows a task until the agent completes it, against a running Aether-os. In GitHub Actions since 2026-12-24 (the Flow workflow: the all-in-one image, on pushes to `main`, nightly and on pull requests changing the flow). Since 2026-12-24 it also assigns a work item to the agent and follows it: Kairos's `ergon.work-assigned` automation starts the task, Ergon moves the work to review, the person approves it, done. Since 2026-12-25 a task whose draft the person approves and a workflow run (a task, then an approval) started by hand, and the browser suite writes a workflow step by step. Not yet: sandboxes and repositories. |

## 2. Security and identity

| Missing | Where it's designed | Notes |
|---|---|---|
| ~~**Password reset**~~ | `../pistis/CLAUDE.md` (Verifying addresses and resetting passwords) | Built (2026-12-23): a link emailed to the account's address, single use, 30 minutes; asked for on Pistis's sign-in page, rate-limited. Emails are written to Pistis's log (`EMAIL_DRIVER=log`) until there's a real sender (SMTP, Resend or SES). |
| ~~**Email verification for password users**~~ | `../pistis/CLAUDE.md`, `invitations.md` | Built (2026-12-23): a link emailed when a password user is created or their address changes, and on request; opening it sets `emailVerified`, so their invitations are granted. The same log-only sender. |
| ~~**A real email sender in Pistis**~~ | `../pistis/CLAUDE.md` (Verifying addresses and resetting passwords) | Built (2026-12-24): `EMAIL_DRIVER=smtp` through `SMTP_URL`, as Kerykes sends; Faber deploys it with the URL from OpenBao. Resend's or SES's own APIs would be another driver. |
| **Multi-factor authentication** (TOTP, WebAuthn) | `mfa.md` (Design, 2026-12-27; steps 1 to 6 built) | Built: authenticator apps, passkeys and security keys, and recovery codes for password users (Pistis's second-factor page, Security page, operator's reset, `mfaEnabled` on user events), `auth_time` and `amr` on tokens and a fresh sign-in (Krepis's `@RequireRecentSignIn`, `/auth/reauthenticate`, Polis's organization deletion), organizations requiring it (Polis's `requireMfa`, enforced by Pistis at sign-in and on every token, a factor set up while signing in, `PISTIS_REQUIRE_MFA`; Atlas's Settings and Members). An external provider's own second factor counts (its `amr` or `acr`, `secondFactor: provider | pistis`). Signing in with a passkey alone (`amr` `hwk mfa`, the password kept), and the browser suite's steps. Not built: removing a password (open question 1). |
| **Rate limiting** on the public APIs | `api.md` (Rate limiting) | Done (2026-12-09): Krepis's `RateLimitModule`, limits per caller, organization or address, counted in each service's Postgres so replicas share them. Pistis counts failed password sign-ins and token requests in its store; every other service has a default per caller, and named limits on what costs (Hephaestus's tasks and sessions, Proxenos's refused webhooks, Pylon's model calls and embeddings, Seshat's search, Themis's checks, Kriterion's judgements, Loculus's uploads, Polis's new organizations, Initium's onboardings). |
| **Deleting a user and their personal data** | `deletion.md` (Erasing a person's account) | Built: Pistis erases an account (the person on `/account/delete`, or the operator), Polis and Kerykes forget them, owners and admins are told. Left: their routine tokens in OpenBao; persons in Polis, assignments in Ergon and stewards in Episteme hold names and addresses, which the organization deletes with the person. |
| ~~**A service account per automation**~~ | `automations.md` (Its own service account), `identity.md` | Done (2026-12-10): an automation created without a service account gets its own (Pistis, with organization `member` and project `editor` in Polis, made with the caller's token), disabled when it's archived. Naming an existing one still works; Iris's form still asks for one. |
| **Chat action tokens** (Kairos's delegation done, 2026-12-10: automation tokens) | `identity.md` (Not yet) | Proxenos answering reviews from Slack or Teams as the linked person. |
| ~~**`ETag` / `If-Match` on every API**~~ | `api.md` (Optimistic concurrency) | Done (2026-12-09): Krepis's `@ETag` and `assertIfMatch` (Express's own content ETags off), on every resource that changes, in every service; what isn't versioned, and why, is in `api.md`. |
| ~~**Loculus refusing tokens older than an access change**~~ | `identity.md` (Revocation) | Done (2026-12-09): Loculus consumes Polis's access changes over RabbitMQ (its inbox) and refuses older tokens with `403 ACCESS_CHANGED`, like every other service. |
| **Deletion: what's left** | `deletion.md` (Built so far) | Owners delete an organization from Atlas's Settings (a grace period, keeping it, its tasks cancelled, its automations held and workflow runs cancelled, its owners emailed, every service's purge), and archived projects from Atlas's project page. Left: an export of the organization's data, Proxenos's installations and routine tokens in OpenBao. |

## 3. Services that don't exist yet

| Service | Where it's designed | What waits for it |
|---|---|---|
| **Themis** (policy sets, their checks, the platform's bundle and agent versions' pins are built: `../themis/`) | `policies.md` (Next steps), `../themis/CLAUDE.md` | Iris's Policies pages and choosing a pin on an agent version built (2026-12-23). Left: pruning versions nothing pins. |
| **Kriterion**: offline evaluations (evaluators, their versions and `judge` checks are built: `../kriterion/`) | `../kriterion/CLAUDE.md`, `skills.md`, `learning.md` | First slice done (2026-12-09): suites in versions (cases with acceptance criteria, judges pinned), evaluations of an exact agent version (one Hephaestus task per case and repetition, through `task.create`; Hephaestus's tasks take `agentVersionId`), followed from Hephaestus's events and summarized. Cancelling an evaluation (its tasks through Hephaestus's `task.cancel`), its cost from Pylon (`GET …/usage`, `costUsd` kept current) and a cost limit (`maxCostUsd`, checked every minute) done (2026-12-10). Iris's Evaluators and Suites pages and a project's Evaluations tab built (2026-12-23). Left: skill versions' evaluations; skill evolution (phase 4); a hard per-task cap for evaluations (**Proposal**). |
| **Agent outcomes**: whether agents are getting better (learning signals over time) | `outcomes.md` (Design, 2026-12-27), `learning.md` (phase 2) | Step 1 built: Hephaestus's signals (people rate a finished task's result on its page in Iris, `task.feedback-recorded`; `artifact.delivery-changed`; `task.outcome-recorded` with the skills read, the knowledge used and the time paused or waiting for review). Step 2 built: Kriterion keeps one outcome per task and serves measures with intervals and version comparisons (earlier tasks through Hephaestus's announcement, the backfill; each task's cost read from Pylon). Step 3 built: Iris's Outcomes page for an agent and Atlas's Agent quality page. Step 4 built: regressions detected by Kriterion, told by Kerykes to the owners and admins, marked on both pages (whoever published it among them: only they may). |
| **Skill evolution**: skills improved from how the work went | `skill-evolution.md` (Design, 2026-12-28), `skills.md` (phase 4), `learning.md` | Steps 1 (Kriterion's paired evaluation comparisons and Iris's side-by-side page), 2 (trial agent versions: any draft evaluated before it's published, Iris's "Evaluate this draft") 3 (candidates written by hand: checks, evaluation, review, provenance, drafted agent versions, deprecation; Iris's pages, Kerykes's notice) 4 (the curator: Hephaestus's evidence and tools, Agora's extractions, Archeion's `skill-curator` kit, Atlas's Skill evolution page, Iris's Turn into a skill) 5 (suites from tasks: Hephaestus's brief endpoint, Kriterion's versions from tasks, held-out evidence in comparisons) and 6 (signals: quality per skill version, Kriterion's opportunities and struggling skills, extractions started from them by Agora's settings, the Kairos catalogue) built. Next: a target suite from an opportunity's other tasks; later, cases with repositories and input files. |
| **Archeion**: templates and starter kits (the catalog, rendering and composition are built: `../archeion/`) | `archeion.md`, `../archeion/CLAUDE.md` | Catalog done (2026-12-25): templates and starter kits in semver versions, packages checked and kept in Loculus, starter kits' dependencies resolved on publishing, events. Rendering and composition done (2026-12-25): Handlebars in a worker, files from part of the model, kits with files, compositions and renders, the examples and the seed. Scaffolds on tasks done (2026-12-25): renders kept as a zip of the project's files, Hephaestus pinning a task's or template's scaffold and writing and committing it before the agent runs, Iris's forms and task page. Provisioning plans done (2026-12-26): plans with a project, the composition's resources and a setup task, Initium's plan applications (resumable), Atlas's Templates & kits and New project from a kit. The whole flow in `e2e/` makes a project from a kit (2026-12-26), without a repository. Automations in plans and Kerykes's notice when an application stops done (2026-12-26). Agora's skills in plans, the `project-agent` kit (a skill, an agent pinning it, its automation) and a kit chosen in the onboarding's project step done (2026-12-26); kits that write files there too (2026-12-27: a setup agent from the shared `setup-agent` template, a service account Initium makes with the person's token, the model key before the project). The shared catalog done (2026-12-26): the platform's own kits (the examples by default) loaded when Archeion starts, read by every organization, resolved after its own; Atlas lists them and the onboarding ends there, Iris offers them as scaffolds. New repositories for a plan's project done (2026-12-27: Proxenos creates them in a GitHub organization, Initium's `newRepository`, Atlas's plan page), and in the onboarding (2026-12-27: a `github` step before the project, the kit's repository on the project step). Task and work templates in plans (2026-12-27: Hephaestus's and Ergon's, in the plan's project; the `laravel-project` kit) and importing, publishing and deprecating packages in Atlas (2026-12-27) done. Councils, workflows, policy sets and Episteme resources in plans (2026-12-27: published when applied, a policy set's version pinned by the plan's agents, the person applying as the knowledge's owner steward; the `release-review` kit) done. Organizations sharing kits with each other (offers the other organization accepts; a shared kit's dependencies from its owner's catalog), and archiving, sharing and importing zips in Atlas done (2026-12-27). Kerykes telling an organization of an offer and accepted shares among Iris's scaffold choices done (2026-12-27). |
| **Echo**: voice (scaffolded: `../echo/`, health only; started by `pnpm start:dev`, checked in CI) | `interaction.md`, `../echo/CLAUDE.md` | Talking to sessions over WebRTC. |
| **The meeting agent** (Recall.ai through Proxenos) | `interaction.md` | Meetings into proposed knowledge. |

## 4. Gaps in the services that exist

**Polis**
- ~~Invitations and the `requireVerifiedEmail` setting~~: built, with Pistis's `emailVerified` (2026-12-18, `invitations.md`).

**Initium**
- ~~Switching the colleagues step to Polis's invitations~~: built (2026-12-18).
- Templates (suggested structure, a starter agent); what happens to abandoned organizations (open questions 3 and 4).

**Hephaestus**
- Claude Code routines (`routines.md`, Not yet): "runs in Claude Code" on Iris's task page, policy checks on what's sent and received, automations' tasks, `command` checks, integration tests and a live run. A person's own tasks running on their routine (their Claude subscription) are built (2026-12-20), with Iris's agent version form, token form and the session linked in the task's activity.
- Policy checks: changing a task's output, adding messages to the input (`policies.md`, Next steps 2). `redact` and `transform` on the input and tool calls, denied tool calls returned to the agent, and decisions on the run's trace in Jaeger and Langfuse are built (2026-12-05).
- Task plans' nesting (`parentKey`), inputs, templates and milestones on entries; a failed subtask's partial artifacts passed to the planning agent (`tasks.md`, Task plans and Subtask failure). Agents submitting a `task_plan` that becomes subtasks is built (2026-12-11), and a failed subtask going back to the planning agent to revise the plan or give up (2026-12-17).
- Typed template inputs, expected artifacts, templates in plans and automations, criteria from spec requirements, sandboxes across long waits (`tasks.md`, Not yet).
- A tool call's start in the activity log, streaming instead of polling, retention (`tasks.md`).
- ~~A migration dropping the model tables Pylon took over~~: done (2026-12-04, `DropModelTables`).
- Councils: asking for another round or stopping the discussion from Iris, members answering in parallel (`councils.md`).

**Pylon**
- Fallback models; `maxCostUsd` on templates and automations; project maximum and default budgets; `pausedTimeoutDays` (`models.md`).
- Model policy is built (Pylon asks OPA before every call, 2026-12-05); Agora checks a new version's model against it, and its backfill sends versions' pins again (2026-12-06); a project's sets still decide only at call time (`policies.md`, Models).

**Kairos**
- Other triggers: Slack, Jira (schedules done 2026-12-09, task outcomes in Hephaestus done 2026-12-10: `automations.md`, Schedules and Task outcomes; their forms in Iris built 2026-12-25); comment filters; automation templates (the per-automation concurrency limit done 2026-12-10: `maxActiveTasks`, `automations.md`; its field in Iris's form built 2026-12-25).
- Workflows built 2026-12-10 (`workflows.md`: versions, task, wait, approval, branch and end steps, started by automations, by Ergon's work assignments and by hand with the workflow's own service account; Kerykes notifies approvers). Event steps (waiting for one of the catalogue's events) built 2026-12-11. Work steps (creating and moving Ergon's work) built 2026-12-18. Iris's pages (editor, versions, runs, approvals, starting by hand) built 2026-12-24; its step-by-step editor (a form per step, the JSON beside it) 2026-12-25. Not yet: parallel steps, work steps that assign work.
- Event triggers built 2026-12-10 (`automations.md`, The platform's events: a catalogue of Ergon's, Proxenos's, Seshat's, Hephaestus's and Kriterion's events, conditions over their fields, loop rules). Pull requests (`git.pull-request.updated`, with its projects from Proxenos) and workflows' event steps built 2026-12-11. Iris's form built 2026-12-25. Not yet: a limit on fires per hour (**Proposal**).

**Kerykes**
- Rate limits, watchers, Slack and Teams, bounce handling, inbox retention, organization defaults and project overrides of preferences (`notifications.md`; each user's preferences and the daily digest are built).
- Emails for the knowledge inbox (`knowledge.md`); invitations' emails are built. A real email service (Resend or SES): until then `EMAIL_DRIVER=log` writes emails to the log.

**Proxenos**
- Only GitHub: Slack, Teams, Jira and Recall.ai connections are all to come.

**Loculus**
- ~~Refusing uploads in a suspended organization or archived project, sweeping unfinished uploads~~: done (2026-12-04). Still: retention, deleting a task's files with it, events (`files.md`).

**Ergon**
- ~~Assignments to teams and councils~~: done (2026-12-17; recorded only: a council's session isn't started on its work, a team's people aren't told).
- ~~Comments, artifacts, workflow runs as executions, handoffs, tools for agents and the `work-item.create` command, queues and templates~~: done (2026-12-17). Kairos's workflow steps that create and move work done (2026-12-18: the `work-item.transition` command, work steps). Still: work steps that assign work, cancelling an agent's task on a takeover, notifications for handoffs and queues (Kerykes), configurable types (`../ergon/CLAUDE.md`). Iris's pages for them built (2026-12-17).

**Episteme**
- ~~Attachments, review schedules, taxonomy, converting files, re-indexing, and its pages in Iris and Atlas~~: done (2026-12-25). Still: moving Seshat's governance over (open question 2, decided 2026-12-25; the import waits until Episteme's model is proven), restricted resources, review rules per type, external sources (`../episteme/CLAUDE.md`). Telling owners about indexing failures done (2026-12-25).

**Seshat**
- Organization-wide items written in Seshat, more Office formats, OCR for scanned PDFs (`../seshat/CLAUDE.md`).

**Krepis**
- ~~Pruning the inbox~~: done (2026-12-04, `InboxPruner`). Still: validating incoming event payloads at runtime (`../krepis/CLAUDE.md`).

## 5. User interfaces

| Missing | Notes |
|---|---|
| ~~**Work (Ergon) in Iris**~~ | Built (2026-12-10): a project's work items (list by status, create with a brief), a work item's page (transitions, assigning a person or an agent and ending it, its tasks, its record), and `ergon.work-assigned` automations in Iris's automation form. Dependencies, parts (child work), editing a work item and the organization's work outside any project built (2026-12-17). Assigning teams and councils, comments, artifacts, handoffs, queues and templates built (2026-12-17). |
| ~~**Knowledge governance (Episteme) in Iris**~~ | Built (2026-12-23): the organization's Knowledge pages: resources with filters, a new one with its first draft, a resource's published content, drafts, review and publication, versions with diffs and reviews, stewards, scopes, archiving and the record. Governance in Atlas built (2026-12-24): Knowledge resources (by owner and team, what needs attention, stewards, scopes, archiving, versions, the record) and Reviews & approvals. Taxonomy and re-indexing built (2026-12-25: Atlas's Taxonomy page and indexing list, Iris's category and metadata fields, converting files, re-indexing). Review configuration waits on Episteme. |
| ~~**Onboarding (Initium) screens**~~ | Built in Atlas (`/onboarding`, `../ui/atlas/`): a signed-in person sets up an organization step by step through Initium. |
| ~~**Invitations setting in Atlas**~~ | Built (2026-12-23): the organization's `requireVerifiedEmail` setting, turned over by owners (on Atlas's Settings page since 2026-12-24). |
| ~~**Capabilities, Evaluations and Policies in Atlas**~~ | Built (2026-12-24), read only: tool servers and skills with the agents using each, evaluators, suites and every project's latest evaluations, and policy sets by scope with their pins; each with what needs attention, linking to Iris where they're written. |
| **Atlas's other "Soon" pages** | Applications (Pistis has no API for its clients) and Deployments (not designed). The Audit log page is built (2026-12-24, Mnemon, `audit.md`), with Pistis's service accounts, API keys and sign-ins since the same day; it doesn't see files yet, which publish no events. Roles & permissions (Polis's `GET /v1/roles`), Workflows, Triggers and Executions (Kairos and Hephaestus, every active project's) built (2026-12-24); the Organization profile entry was dropped. |
| ~~**The copilot outside projects**~~ | Done (2026-12-25): cancelling, retrying and deciding on drafts from the copilot (cards the person confirms), the copilot on the organization's pages (its session held in a project the person picks) and inline on the task page (`interaction.md`). |
| ~~**Knowledge an execution used**~~ | Done (2026-12-25): Hephaestus keeps what each execution's knowledge and concept tools returned, and the task page lists it per execution (`knowledge.md`). |
| ~~**End-to-end tests of the UIs**~~ | Built (2026-12-24): the browser suite (`e2e/browser`, Playwright, run by the Flow workflow): signing in, Atlas's onboarding and its Members, Models & providers, Capabilities, Councils and Settings pages, Iris's organization and project pages and its redirects to Atlas. Most pages (Iris's tasks, work, knowledge, sessions; Atlas's people, teams, knowledge) aren't driven yet. |

## 6. Documents that no longer matched the code

Corrected on 2026-12-04 (kept here so the review's record is complete):


- ~~`models.md` said policy checks, the gateway's HTTP endpoint and LLM spans to Langfuse weren't built~~: all three are; corrected.
- ~~`identity.md`'s "reacting to Polis's revocation events"~~: made precise. Suspension is enforced (Hephaestus from the event, the others by asking Polis on writes), and since 2026-12-05 every service refuses a token older than a change to its principal's access (`AccessChangesModule`; Loculus since 2026-12-09).
- ~~`../faber/CLAUDE.md` said services don't read OpenBao yet~~: they do for tenants' secrets; it now says only their own configuration secrets are missing.

## Suggested order

1. Images, then Faber: `init`, `check`, `image`, `generate`, the components, both targets and every service's program are built (roadmap step 4); next a first real deployment (Docker on one host is the shortest): nothing ships without it.
2. ~~Password reset and email verification in Pistis~~: built (2026-12-23), with Atlas's `requireVerifiedEmail` setting; the emails go out through SMTP since 2026-12-24 (`EMAIL_DRIVER=smtp`, as Faber deploys it).
3. ~~Rate limiting on the services' APIs~~: every service limits its callers, every count shared by a service's instances (2026-12-09).
4. ~~Episteme's pages in Iris~~: built (2026-12-23): resources, drafts, review, publication, versions and diffs, stewards and scopes, the record.
5. ~~Themis's and Kriterion's pages in Iris~~: built (2026-12-23): Policies (sets, versions with a Rego editor, OPA's checks, publish, deprecate), the pin on an agent version, Evaluators, Suites, and a project's Evaluations tab.
