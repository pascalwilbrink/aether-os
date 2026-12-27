# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Initium

Initium is Aether-os's **onboarding** service: a person who has signed in (a Pistis user) creates an organization from scratch and sets it up, step by step. It also **applies Archeion's provisioning plans** (`../docs/archeion.md`, Applying plans): a new project from a starter kit, its agents and the task that writes its first files, made with the person's own token. *Initium* is Latin for "a beginning".

Package: **`@aether-os/initium`**, port **`3015`**, database `initium`.

Status: the API (What's built, below); its screens are Atlas's `/onboarding` (`../ui/atlas/CLAUDE.md`, Onboarding) and the plan pages under Templates & kits.

Read the root `../CLAUDE.md` first, and `../polis/CLAUDE.md` before changing any step: nearly everything Initium does is a call to Polis.

## Decisions

| Question | Decision |
|---|---|
| **Who onboards** | **Signed-in people only.** Signing up is Pistis's: Initium starts once the person has a Pistis account and a token without an organization (`resource=urn:aether-os`). Service accounts and services can't onboard (`403`). |
| **The steps** | `organization` (required, first), then in any order, each skippable: `structure` (departments and teams), `modelKey` (the organization's key for a model provider), `project` (the first one), `invitations` (colleagues); `nextStep` offers them in this order, the key before the project, so a kit's agents and setup task have a key. `complete` skips what hasn't started. |
| **Whose authority** | **The person's own token, never Initium's.** Every call to Polis and Pylon carries the request's token, so the owning service checks its own permissions (creating an organization: any user, who becomes its owner; departments and teams: `org:manage`; the project: `project:create`, and its automation `automation:manage`; persons and invitations: `member:manage`; the key: `org:secret:write`). Initium has no platform permission; its Pistis client only makes a kit's setup account with the person's token (`member:manage`). |
| **The organization's token** | The `organization` step takes any user token. Every later step needs a token **for the onboarding's organization** (`resource=urn:aether-os:org:<id>`, which the person can get once the organization exists): with another one it's `403 ORGANIZATION_TOKEN_REQUIRED`, with the organization's ID in the problem. |
| **What Initium keeps** | Each step's plan and the IDs Polis gave back (`onboardings.steps`, `jsonb`), never secrets: the model key goes to Pylon (OpenBao) and is never stored, logged, returned or put in an event. Polis stays the owner of everything created. |
| **Retries** | Steps record each ID as it comes back, outside any long transaction (the row is reloaded under a lock for each record), so a step that failed half way (`in_progress`) resumes with the same request. Something Polis already has from a lost answer is **taken over** only if it's the same person's: an organization the caller owns with that slug (from their memberships), a department, team or project with that slug that the caller created (`createdBy`), a person with that email address, an existing membership. Otherwise Polis's refusal comes back (`409 …_SLUG_TAKEN`). |
| **Changing a half-done plan** | Allowed for what wasn't created yet (a refused slug can be corrected); what exists must stay as it was (`STEP_PLAN_CHANGED`). A done step repeats only with the same plan (an idempotent retry), except the model key, which may be replaced. |
| **Invitations** | Each colleague becomes a **Polis person** (linked to their Pistis user by email address) and is **invited** with the chosen role (`admin`, `member` or `viewer`; owners are made in Atlas) through Polis's invitations (`../docs/invitations.md`). Polis grants it at once to someone signed up with a verified address (`member`), or when they sign up (`invited`); someone with access already is `member`. Kerykes emails the invitation. Initium never creates memberships. |
| **One at a time** | One onboarding in progress per person (a partial unique index); starting again returns it. Completed and abandoned ones are kept. Abandoning leaves what was created in Polis. |
| **Events** | `onboarding.started`, `.step-finished`, `.completed`, `.abandoned` on `initium.events`, with the onboarding as aggregate, IDs and states only (`../contracts/initium.asyncapi.yaml`). Initium consumes nothing yet. |

## Open questions

1. ~~**Accepting an invitation automatically.**~~ **Built:** Polis grants invited roles itself (`../docs/invitations.md`); the step creates each person, then invites them (`invitePerson`; `INVITATION_PENDING` on a retry reads the pending one back, `PERSON_HAS_ACCESS` is `member`).
2. ~~**Emailing colleagues.**~~ **Built:** Kerykes on Polis's `person-invitation.created`, not on Initium's events.
3. **Templates.** A starter agent in the first project: **built** as a starter kit chosen in the project step (`starterKit`, below; the shared `project-agent` kit). Left: suggested departments and teams by kind of organization.
4. **Abandoned organizations.** An organization created and then abandoned stays in Polis; should Initium ask Polis to suspend it, or is that the owner's choice?

## What's built

- **`../contracts/initium.openapi.yaml`** (0.6.0: the project step from a starter kit, its setup agent, account and task) and **`../contracts/initium.asyncapi.yaml`** (0.2.0: `plan-application.completed` and `.stopped`), generated into `libs/core` with Polis's, Pylon's, Kairos's, Archeion's, Agora's, Hephaestus's and Proxenos's clients (`pnpm generate:api`).
- **`libs/onboarding`:**
  - `domain/onboarding.ts`, pure and unit-tested: the steps and their statuses, what may run when (`mayRun`, `skip`, `complete`, `assertMayAbandon`), plans (`structurePlan` with slugs from names, `invitationsPlan`), and changing a half-done plan (`keepsCreated`, `withCreated`).
  - `OnboardingStore`: the `onboardings` table; `change` reloads the row under a lock, applies a mutation, bumps `version` and writes its events to the outbox in one transaction.
  - **The project step from a kit** (`starterKit: { versionId, parameters, setupAgent }`): through the `KitProjects` port (`kit-projects.ts`, provided by `PlanApplicationsModule`, global, so the libraries don't import each other in a cycle): Archeion's plan made with the person's token and `Idempotency-Key` `onboarding:<id>:project:<hash of the step's plan and kit>` (the parameters' keys sorted, so the same step gives the same plan), with `setupAgent` (`{ modelProvider, model, sandboxImage? }`) asked as the plan's `setupAgent` from `template:setup-agent@^1`; when the plan has a setup task, a service account for it (`PlanGateway.setupAccount`: Pistis's `Setup: <project>`, an active one the person made with that name taken over, then an organization `member` in Polis, `MEMBERSHIP_EXISTS` taken over), then applied as a plan application with it; a step stopping is the step's problem, and sending the step again resumes the application where it stopped. The step records `starterKit` (`versionId`, `planId`, `planApplicationId`, `serviceAccountId`, `setupTaskId`), and the onboarding's own work automation is skipped when the kit makes an automation.
  - `OnboardingService`: the steps, calling `PolisGateway`, `PylonGateway` and `KairosGateway` (the automation a new project starts with, so an agent made responsible for work starts on it: made once, after the step is recorded, and never failing it; generated clients, the person's token passed on, `upstreamCall` turning their answers into problems: refusals with their status and code, failures `503`); `OnboardingController` (`/v1/onboardings…`, `@Authenticated()`; the service checks the person and the organization's token).
- **`libs/applications`** (plan applications): `/v1/organizations/{organizationId}/plan-applications` (`PlanApplicationsController`, a person's token for the organization; others' applications are a 404): `POST` applies a plan (`{ planId, serviceAccountId?, repositoryId? }`; one per plan, its existing application `200`, else `201` once it's `completed` or `stopped`), `GET` lists the caller's (`?planId=`), `GET …/{id}`, `POST …/{id}/resume` (from the stopped step; `APPLICATION_RUNNING` while one runs, unless for over 10 minutes). `steps.ts` (pure, `steps.spec.ts`): the plan's steps as `StepRecord`s (`applicationSteps`: Polis's departments, teams and projects, Agora's agents and skills (a skill with the name the person made is taken over on `SKILL_ALREADY_EXISTS`, `PlanGateway.createSkill`), Kairos's automations (in the step's project; Kairos has no idempotency key, so one with the same name the person made there is taken over, `PlanGateway.createAutomation`), Hephaestus's tasks; the setup task given `serviceAccountId`, else `APPLICATION_INVALID`, and an `access` step (`polis` / `project-role`) right after the plan's project making that service account `editor` there, since Pistis issues a task token only for a role in the task's project (`PlanGateway.grantProjectRole`, Polis's project memberships; a role it has already is taken over); with `repositoryId` a `repository` step after the plan's project (`planProject`), the setup task working in its link; else `APPLICATION_INVALID` without a project) and `filled` (`$ref:steps.<key>.<field>` from the steps done: the ID under the step's key, a skill's name under `resultKey(key, 'name')`). `PlanApplicationsService` applies them in order, saving each result as it comes back (`plan_applications`, `steps` jsonb, migration `PlanApplications`; never a transaction across a call): Polis through `PolisGateway` (a slug taken over when the person made it), the others through `PlanGateway` (`HttpPlanGateway`: Archeion's plan, Agora's agent, version and publishing (each recorded, so a resume goes on from there), Proxenos's link (an existing one taken over), Kairos's automation, Polis's project role for the setup task's service account, Hephaestus's task with `Idempotency-Key` `plan-application:<id>:<key>`, retried while Hephaestus hasn't its copy of a new agent (`APPLICATION_OPTIONS`)); a refusal or no answer stops it with the step's `error` (`plan-application.stopped`), else `plan-application.completed`.
- **`src/`:** configuration (`POLIS_URL`, `PYLON_URL`, `KAIROS_URL`, `UPSTREAM_TIMEOUT_MS` besides the database, RabbitMQ and Pistis; `ARCHEION_URL`, `AGORA_URL`, `HEPHAESTUS_URL`, `PROXENOS_URL` and `PISTIS_URL` (a setup task's service account), without which a plan's steps there are `503`), `/health` (the database, RabbitMQ, Pistis, Polis, Pylon), events (publishes `initium.events`), migrations `Initial`, `PlanApplications`.
- **Tests:** `pnpm test`: the domain, the service against fakes of Polis, Pylon and the store (`test/fake-polis.ts`, `test/fake-pylon.ts`: steps, resuming, taking over, tokens, secrets kept out), the upstream error mapping. `pnpm test:e2e` against Postgres and RabbitMQ with Polis and Pylon faked (`test/onboarding.e2e-spec.ts`, `test/health.e2e-spec.ts`), and plan applications with `test/fake-plan-gateway.ts` (`test/plan-applications.e2e-spec.ts`: a plan applied once with the person's token, a stopped step resumed, a project taken over, an existing project, refusals, an owner not answering).
- **Screens:** Atlas's `/onboarding`, and its plan pages (`/catalog/plans/{planId}`).

```bash
pnpm start:dev   # after `pnpm env:sync` at the root (../); build, migrate, watch (port 3015)
pnpm generate:api                        # types and Zod from ../contracts/initium.*.yaml; Polis's and Pylon's clients
pnpm build | lint | test
pnpm test:e2e                            # against Postgres and RabbitMQ (Testcontainers; needs Docker)
```

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Initium's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Named limits (`RATE_LIMITS` in `@initium/core`): starting onboardings (`onboardings.create`, 10 an hour per person; starting again counts too); everything else `RATE_LIMIT_DEFAULT` (1,200 a minute per caller). Tests: `test/rate-limits.e2e-spec.ts`. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## Rules

- Follow `../docs/engineering.md` and `../docs/api.md` like every service: controller → service → store, the domain pure, Zod DTOs from the spec, events through the outbox.
- **Never call Polis, Pylon or a plan's owners (Archeion, Agora, Hephaestus, Proxenos) with anything but the person's token**, and never add a platform permission to Initium to get around one of theirs: settle it in the owning service (open question 1).
- **Never hold a transaction open across a call to another service**: record progress with `OnboardingStore.change` (a plan application saves each step's result as it comes back).
- **No secrets, names or email addresses in events or logs.** The model key is passed through only.

## What Initium must not own

Organizations, departments, teams, persons, projects and memberships (Polis); accounts and tokens (Pistis); model keys (Pylon, OpenBao); plans and what's in them (Archeion), agents (Agora), tasks (Hephaestus), repository links (Proxenos); notifications (Kerykes); screens (Iris, Atlas).
