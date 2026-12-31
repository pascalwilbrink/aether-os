# User journeys

What people do with Aether-os, and what each service does along the way. Each journey has a short description, a sequence diagram, and what isn't built yet. The diagrams leave out what every call does anyway: Krepis checks every token and permission, every change is published as an event through an outbox, and every request is traced.

Status: documentation of what's built (2026-12-26; journey 13 added 2026-12-31). Each journey links to the design that owns it; when a journey changes, change it here too. The parts not built yet are marked in each journey.

| # | Journey | Who | Services |
|---|---|---|---|
| 1 | [Starting an organization](#1-starting-an-organization) | A person new to Aether-os | Pistis, Initium, Polis, Pylon, Kerykes |
| 2 | [Building and publishing an agent](#2-building-and-publishing-an-agent) | A developer | Iris, Agora, Pylon, Hephaestus, Themis |
| 3 | [Running a task and reviewing its result](#3-running-a-task-and-reviewing-its-result) | A project member, then an approver | Iris, Hephaestus, Pistis, Pylon, OPA, Seshat, Loculus, Kriterion, Kerykes |
| 4 | [From a GitHub issue to a pull request](#4-from-a-github-issue-to-a-pull-request) | Someone filing an issue | GitHub, Proxenos, Kairos, Hephaestus |
| 5 | [Work assigned to an agent](#5-work-assigned-to-an-agent) | A team lead | Iris, Ergon, Kairos, Hephaestus, Kerykes |
| 6 | [Talking to an agent or a council](#6-talking-to-an-agent-or-a-council) | A project member | Iris, Hephaestus, Pistis, Pylon, Seshat |
| 7 | [Knowledge, from proposal to search](#7-knowledge-from-proposal-to-search) | Agents, approvers, knowledge stewards | Hephaestus, Seshat, Episteme, Pylon |
| 8 | [A budget runs out](#8-a-budget-runs-out) | An organization's admins | Pylon, Hephaestus, Kerykes, Iris |
| 9 | [A policy stops an agent](#9-a-policy-stops-an-agent) | A security or compliance owner | Themis, OPA, Hephaestus, Pylon |
| 10 | [Evaluating an agent version](#10-evaluating-an-agent-version) | A developer comparing versions | Kriterion, Hephaestus, Pylon |
| 11 | [A task that starts from a scaffold](#11-a-task-that-starts-from-a-scaffold) | A project member | Iris, Hephaestus, Archeion, Loculus |
| 12 | [A new project from a starter kit](#12-a-new-project-from-a-starter-kit) | An organization's owner or admin | Atlas, Archeion, Initium, Polis, Agora, Proxenos, Hephaestus |
| 13 | [Exporting, then deleting an organization](#13-exporting-then-deleting-an-organization) | An organization's owner | Atlas, Pistis, Polis, every service, Loculus, Kerykes, Mnemon |

## 1. Starting an organization

Someone signs in for the first time and sets up an organization (`../initium/CLAUDE.md`, `identity.md`, `invitations.md`).

1. **Sign in.** The person signs in through Pistis, with a password or an external provider such as Entra ID. Pistis is the only token issuer. A first token isn't for any organization yet (`resource=urn:aether-os`).
2. **Create the organization.** Initium's first step creates it in Polis with the person's own token, and Polis makes them its owner. Initium never acts with a token of its own: each service checks its own permissions.
3. **A token for the organization.** Every later step needs a token scoped to the new organization. Pistis issues it, with the person's roles from Polis as claims (`org_roles`).
4. **Set it up.** Each of these steps is optional and can come in any order: departments and teams, a first project (Polis), the organization's model key (passed straight to Pylon, which stores it in OpenBao), and colleagues. Each colleague becomes a Polis person with an invitation for their role (`invitations.md`): Polis grants it at once to someone signed up with a verified address, and Kerykes emails the rest.
5. **Colleagues join.** When an invited colleague signs up with that verified address, Polis links them to their person and grants the role; the inviter is told. In Atlas, an owner or admin follows invitations (the Invitations page, revoking pending ones), invites more people from the People pages, and changes or removes roles.

```mermaid
sequenceDiagram
    actor P as Person
    participant Pistis
    participant Initium
    participant Polis
    participant Pylon
    participant Bao as OpenBao
    participant Kerykes

    P->>Pistis: sign in (password or external provider)
    Pistis-->>P: token without an organization
    P->>Initium: start onboarding, organization step
    Initium->>Polis: create organization (person's token)
    Polis-->>Initium: organization, person is its owner
    P->>Pistis: token for the new organization
    Pistis->>Polis: memberships of this user
    Pistis-->>P: token with org_roles owner
    P->>Initium: structure, project, model key, colleagues
    Initium->>Polis: departments, teams, project, persons, invitations
    Polis->>Polis: grant invited roles to signed-up, verified colleagues
    Polis-)Kerykes: person-invitation.created
    Kerykes->>Polis: the invited address
    Kerykes-)P: email to each invited colleague
    Initium->>Pylon: organization's model key
    Pylon->>Bao: store the key
    Note over Initium: steps resume after a failure. The key is never kept by Initium.
    Note over Polis: a colleague who signs up later with the verified address is granted the role then
```

**Not built yet:** Initium's screens (it's an API only), Atlas's `requireVerifiedEmail` setting, a real email service (Kerykes writes emails to its log until there is one), password reset and email verification in Pistis.

## 2. Building and publishing an agent

A developer writes an agent in Iris and publishes a version tasks can run (`../agora/CLAUDE.md`, `skills.md`, `policies.md`).

1. **Create the agent** in Iris, then its first version: instructions, a model from Pylon's catalogue, tools from the organization's tool servers, skills, sandbox and network settings, and optionally a policy set to pin.
2. **Agora checks the version** before it keeps it. It checks the model against Pylon's catalogue and policy, the tools with Hephaestus (which connects to the tool servers), the skills against its own registry, and a pinned policy set with Themis.
3. **Versions never change.** Editing is writing a new version. A version moves from draft to published to deprecated, and only one is published at a time.
4. **Publishing** announces the version on `agora.events`. Hephaestus keeps a copy of agents and published versions to pin and run them, and Ergon keeps a copy of agents (from `agent.created`) to assign work to.
5. **A task pins the exact version** it runs when it's created, so runs are reproducible and can be evaluated per version.

```mermaid
sequenceDiagram
    actor D as Developer
    participant Iris
    participant Agora
    participant Pylon
    participant Heph as Hephaestus
    participant Themis
    participant Bus as RabbitMQ
    participant Ergon

    D->>Iris: new agent
    Iris->>Agora: create agent
    Agora->>Bus: agent.created
    Bus->>Ergon: keep a copy, to assign work to
    D->>Iris: its first version
    Iris->>Agora: create version (draft)
    Agora->>Pylon: is this model in the catalogue and allowed
    Agora->>Heph: check the version's tools
    Agora->>Themis: check the pinned policy set version
    Agora-->>Iris: draft kept, or why it was refused
    D->>Iris: publish
    Iris->>Agora: publish version
    Agora->>Bus: agent-version.published
    Bus->>Heph: keep a copy, to pin and run
```

**Not built yet:** choosing a pinned policy set in Iris, and evaluating a draft before publishing it (journey 10 takes published or deprecated versions, through the API only).

## 3. Running a task and reviewing its result

A project member asks an agent to do something, and an approver reviews what it produced (`tasks.md`, `pylon.md`, `policies.md`, `files.md`).

1. **Create the task** in Iris, in a project. It has a brief (description, expected outcome, requirements, constraints, deliverables), an agent, the service account it runs as, and optionally a repository, a budget, knowledge to pin, input files and whether its results need approval. It can also start from a template, which brings acceptance criteria.
2. **Hephaestus queues it** and pins the agent's published version. When its turn comes, the runner exchanges for a **task token** at Pistis: the service account, limited to the task's project, carrying the task's ID. Everything the agent does uses that token.
3. **The run.** If the version needs a sandbox, Hephaestus provisions one: a hardened container with no network, or only the allowed hosts. The agent then runs through Mastra:
   - every model call goes through Pylon, which picks the key, checks the budgets, meters the cost and asks OPA whether the model is allowed;
   - every model input, tool call and output goes through APS, decided by OPA;
   - the agent searches the project's knowledge in Seshat, uses the version's tools, and submits artifacts. Files go to Loculus.
4. **Verification.** After every run, Hephaestus checks each acceptance criterion: commands in the sandbox, artifacts, deliverables, and `judge` criteria through Kriterion. A failure goes back to the agent for another round.
5. **Review.** If the result needs approval, the artifacts stay drafts and the task waits for review. Kerykes tells the project's approvers. An approver approves, rejects, or requests changes, which sends the task back to the agent with the comment.
6. **Done.** Approved, the task succeeds with one primary artifact. Iris follows all of it live (the runner's steps, model calls and tool calls), and links each run's trace in Jaeger and Langfuse.

```mermaid
sequenceDiagram
    actor M as Member
    actor A as Approver
    participant Iris
    participant Heph as Hephaestus
    participant Pistis
    participant Pylon
    participant OPA
    participant Seshat
    participant Loculus
    participant Kriterion
    participant Kerykes

    M->>Iris: new task (brief, agent, service account)
    Iris->>Heph: create task, with an Idempotency-Key
    Heph-->>Iris: task queued, agent version pinned
    Heph->>Pistis: exchange for a task token
    Pistis-->>Heph: token for the service account, this project, this task
    Note over Heph: sandbox provisioned when the version needs one
    loop the agent's steps
        Heph->>OPA: is this input allowed (APS)
        Heph->>Pylon: model call (task token)
        Pylon->>OPA: is this model allowed
        Pylon-->>Heph: answer, cost metered against budgets
        Heph->>OPA: is this tool call allowed
        Heph->>Seshat: search or read knowledge
        Heph->>Loculus: keep a submitted file
    end
    Heph->>Kriterion: judge a criterion
    Kriterion->>Pylon: the judge's model call
    Kriterion-->>Heph: pass or fail, with reasons
    alt a criterion failed
        Heph->>Heph: back to the agent, another round
    else artifacts need approval
        Heph->>Kerykes: task.awaiting-review (event)
        Kerykes-->>A: inbox and email
        A->>Iris: approve, reject or request changes
        Iris->>Heph: review
    end
    Heph-->>Iris: task succeeded, primary artifact
```

**Not built yet:** microVM sandboxes for production, a tool call's start in the activity log, streaming instead of polling.

## 4. From a GitHub issue to a pull request

Someone opens an issue in a repository linked to a project, and an agent answers with a pull request (`git.md`, `automations.md`).

1. **Connecting.** An organization's admin connects the GitHub App through Proxenos, and a project admin links a repository to the project. Then someone creates an automation in Kairos: when an issue is opened or labelled in that repository, start a task with this agent.
2. **The webhook.** GitHub sends the event to Proxenos, which checks its signature, stores it once, and publishes `github.issue.opened`. The event carries the repository, the projects it's linked to, the labels and the author's role on the repository, but never the issue's text, which is untrusted.
3. **The automation fires.** Kairos matches the event against its automations (repository, label, the author's least role, pull requests, Aether-os's own bot). It reads the delivery, then sends `task.create` to Hephaestus as the automation's own service account, with a concurrency key so one issue never has two tasks running at once.
4. **Working in the repository.** Hephaestus asks Proxenos for a repository token, which only a task token can get. It clones the repository and moves it into the sandbox as a git bundle, so the sandbox never sees a token. The agent commits there.
5. **The pull request.** The commits come back out and are pushed to the task tree's own branch, never forced. They become the task's `pull_request` artifact. Once the result is approved (if it needs approval), delivery opens the pull request.
6. **Following GitHub.** Proxenos turns pull request webhooks into `git.pull-request.updated`, and Hephaestus keeps the artifact's state in step. The branch is deleted once the pull request is merged or closed.

```mermaid
sequenceDiagram
    actor U as Issue author
    participant GH as GitHub
    participant Proxenos
    participant Kairos
    participant Heph as Hephaestus
    participant Pistis
    actor R as Reviewer

    U->>GH: open an issue
    GH->>Proxenos: webhook (signed)
    Proxenos->>Proxenos: verify, store once
    Proxenos->>Kairos: github.issue.opened (event)
    Kairos->>Kairos: match automations, concurrency key
    Kairos->>Heph: task.create (command), as the automation's service account
    Heph->>Pistis: task token
    Heph->>Proxenos: repository token (task token only)
    Proxenos->>GH: installation token, this repository only
    Heph->>GH: clone
    Note over Heph: the repository enters the sandbox as a bundle, the agent commits there
    Heph->>GH: push to the task tree's branch
    opt the result needs approval
        R->>Heph: approve (in Iris)
    end
    Heph->>GH: open the pull request
    GH->>Proxenos: pull request webhooks
    Proxenos->>Heph: git.pull-request.updated
    Note over Heph: merged or closed, the branch is deleted
```

**Not built yet:** other providers than GitHub (GitLab, Jira, Slack), filters on comments.

## 5. Work assigned to an agent

A team lead keeps the team's work in Ergon and hands an item to an agent (`../ergon/CLAUDE.md`, `workflows.md`).

1. **The work item.** In Iris, the lead creates a work item in a project with a brief, the same fields a task has. They link its dependencies and parts as needed. Ergon derives whether it's blocked from what blocks it.
2. **Assigning.** The lead makes an agent responsible. Assigning only records responsibility: Ergon never runs agents. It publishes `work-assignment.changed`.
3. **Kairos starts the agent.** An automation on `ergon.work-assigned` in the project reacts. It reads the work item as the automation (an automation token from Pistis) and sends `task.create`. The task's brief is the work item's, with its work context (the work item, the agent, its department and team).
4. **Ergon follows the task.** Hephaestus's task events make an execution of the work item. The task starting moves the work to `in_progress`; the task succeeding moves it to `in_review`, never to `done` by itself.
5. **A person decides.** Kerykes tells the work's reviewers, or the person responsible, or the project's approvers. A person approves (`done`) or requests changes, takes the work over with a handoff, or assigns it to someone else. The agent can also comment, link artifacts and ask for help through Ergon's tools.

```mermaid
sequenceDiagram
    actor L as Team lead
    participant Iris
    participant Ergon
    participant Kairos
    participant Pistis
    participant Heph as Hephaestus
    participant Kerykes
    actor V as Reviewer

    L->>Iris: new work item, make an agent responsible
    Iris->>Ergon: create work item, assignment (responsible, agent)
    Ergon->>Kairos: work-assignment.changed (event)
    Kairos->>Pistis: automation token
    Kairos->>Ergon: read the work item (as the automation)
    Kairos->>Heph: task.create with the work context
    Heph->>Ergon: task.created (event)
    Ergon->>Ergon: execution, work moves to in_progress
    Note over Heph: the task runs as in journey 3, the agent may use Ergon's tools
    Heph->>Ergon: task.succeeded (event)
    Ergon->>Ergon: work moves to in_review
    Ergon->>Kerykes: work-item.status-changed (event)
    Kerykes-->>V: work waiting for review
    V->>Iris: approve, or request changes, or take it over
    Iris->>Ergon: transition or handoff
```

**Not built yet:** starting a council's session on work assigned to it, telling a team's people, cancelling the agent's task when a person takes over. (Kairos's workflows can create and move work since 2026-12-18: `workflows.md`, Acting on work.)

## 6. Talking to an agent or a council

A project member talks to an agent, or to a council of agents, instead of handing it a task (`interaction.md`, `councils.md`).

1. **A session.** On a project's Sessions page, or in the copilot beside any project page, the person picks an agent or a council. Iris's CopilotKit runtime runs on Iris's own server and talks to Hephaestus over AG-UI, with the person's token. The browser never holds a token.
2. **Each turn.** Hephaestus runs the pinned version with a **session token** from Pistis. It acts for the person, read-only, in the project, and can call models through Pylon. The answer streams back as AG-UI events. The copilot also knows which page the person is on, and can open pages, draft knowledge and tasks that the person saves with a click, and propose cancelling or retrying a task or a decision on its draft, which the person confirms on a card.
3. **A council.** In a council session the facilitator answers. It asks members, invites them, holds deliberation rounds and concludes them, and the person can address a member directly.
4. **From talk to work.** The facilitator can propose a plan. The person approves it, choosing the service account its tasks run as, or requests changes. Approval creates a plan task with an entry per member as subtasks. These run like any task (journey 3), and the session follows them. The facilitator also records decisions as proposals in Seshat and writes syntheses.

```mermaid
sequenceDiagram
    actor P as Person
    participant Iris as Iris (CopilotKit runtime)
    participant Heph as Hephaestus
    participant Pistis
    participant Pylon
    participant Seshat

    P->>Iris: new session with an agent or a council
    Iris->>Heph: create session (person's token)
    P->>Iris: message
    Iris->>Heph: AG-UI run (session, messages, page context)
    Heph->>Pistis: session token for the agent that speaks
    Heph->>Pylon: model calls (session token)
    opt a council
        Heph->>Heph: facilitator asks members, holds a round
        Heph->>Seshat: record a decision (proposed)
    end
    Heph-->>Iris: streamed AG-UI events
    Iris-->>P: the answer, who wrote it, its tool calls
    opt the facilitator proposes a plan
        P->>Iris: approve, with a service account
        Iris->>Heph: approve plan
        Heph->>Heph: plan task, a subtask per entry
    end
```

The copilot also sits on the organization's pages outside any project, its session held in a project the person picks, and inline on a task's page (`interaction.md`).

**Not built yet:** voice through Echo and the meeting agent.

## 7. Knowledge, from proposal to search

What agents and people know about a project, and the organization's governed knowledge, and how both reach the agents (`knowledge.md`, `../episteme/CLAUDE.md`).

1. **Project knowledge in Seshat.** People write decisions, conventions, facts, architecture notes and lessons on a project's Knowledge page, and those are accepted at once. They upload documents (through Loculus) and link repositories, whose documents Seshat indexes again after every push.
2. **Agents propose.** An agent's `propose_knowledge` tool, a council's `record_decision`, or the copilot's draft adds a **proposal**. A project's approver accepts or rejects it in Iris. Nothing an agent writes becomes accepted knowledge by itself.
3. **Governed knowledge in Episteme.** Policies, procedures, runbooks and handbooks are edited as Markdown drafts, submitted, approved by a steward and published. Each published version is indexed in Seshat where it belongs (a project, a department, or the whole organization), read-only, and Seshat reports back whether indexing worked.
4. **Search.** Seshat embeds passages through Pylon and searches by keywords and meaning. Agents search and read through their knowledge tools with the task token; knowledge can also be pinned on a task when it's created.

```mermaid
sequenceDiagram
    participant Agent as Agent (Hephaestus)
    participant Seshat
    participant Pylon
    actor A as Approver
    actor S as Steward
    participant Episteme

    Agent->>Seshat: propose_knowledge (task token)
    Seshat-->>A: proposal waiting (Knowledge page)
    A->>Seshat: accept
    Seshat->>Pylon: embed passages
    S->>Episteme: draft, submit, approve, publish
    Episteme->>Seshat: knowledge-version.published (event)
    Seshat->>Episteme: read the version (Seshat's own token)
    Note over Seshat: indexed read-only where it belongs
    Seshat->>Episteme: knowledge-indexing.completed
    Agent->>Seshat: search_knowledge, by keywords and meaning
    Seshat-->>Agent: passages, with status and version
```

**Not built yet:** Episteme's pages in Iris, attachments and review schedules in Episteme, embeddings for organization-wide and department knowledge, notifications for proposals waiting.

## 8. A budget runs out

What happens when an organization, a project, an agent or a task tree has spent its limit (`models.md`, `pylon.md`, `notifications.md`).

1. **Limits.** Owners and admins set the organization's monthly limit in Atlas (Models & providers, with each project's and agent's spend), and each project's and agent's in Iris. Anyone who can create tasks can give a task tree its own limit.
2. **A warning first.** At 80% of a limit, Pylon publishes `budget.threshold-reached`, and Kerykes tells the owners and admins, once per budget and month.
3. **The limit.** When a budget has run out, Pylon refuses the next model call with `402 BUDGET_EXHAUSTED`, naming that budget (the narrowest first: task tree, agent, project, organization). Hephaestus pauses the task; nothing fails. Kerykes tells the owners and admins.
4. **Resuming.** An admin raises the limit (the organization's in Atlas, a project's or an agent's in Iris), or a new month starts. On its next round, the runner puts the paused tasks whose budgets have room back in the queue.

```mermaid
sequenceDiagram
    participant Heph as Hephaestus
    participant Pylon
    participant Kerykes
    actor O as Owner or admin
    participant UI as Atlas or Iris

    Heph->>Pylon: model call
    Pylon-->>Kerykes: budget.threshold-reached at 80 percent
    Kerykes-->>O: budget nearly used
    Heph->>Pylon: model call
    Pylon-->>Heph: 402 BUDGET_EXHAUSTED (which budget)
    Heph->>Heph: task paused
    Heph-->>Kerykes: task.paused
    Kerykes-->>O: tasks paused, link to the budget
    O->>UI: raise the limit
    UI->>Pylon: set budget
    Heph->>Heph: next round, paused tasks with room go back to the queue
```

**Not built yet:** a paused task failing after a number of days, fallback models, a project's maximum and default budgets.

## 9. A policy stops an agent

A security or compliance owner writes a rule, and the next run follows it (`policies.md`, `../themis/CLAUDE.md`).

1. **Write the policy.** In Themis, an organization's policy set (or a project's, or one an agent version pins) holds Rego modules and parameters, in versions. Themis checks a version with OPA before it can be published.
2. **One bundle.** Themis serves one bundle to the platform's OPA: the base policies, and every published version in its own namespace with what it applies to. OPA pulls it and keeps the last one.
3. **Every run asks.** Hephaestus asks OPA about every model input, tool call and output of tasks and sessions, and Pylon asks about every model call. The strictest decision of every policy that applies wins.
4. **The decision.** `allow` lets it through. `redact` and `transform` change the input or a tool call. A denied tool call goes back to the agent as the tool's error. Any other denial fails the task with `policy_denied`, and a policy can require approval before something is delivered. If OPA can't be reached, the run stops: evaluation fails closed. Every decision other than `allow` is on the run's trace.

```mermaid
sequenceDiagram
    actor C as Compliance owner
    participant Themis
    participant OPA
    participant Heph as Hephaestus
    participant Pylon

    C->>Themis: new policy set version (Rego, parameters)
    Themis->>OPA: check the modules
    C->>Themis: publish
    OPA->>Themis: pull the bundle
    Heph->>OPA: input, tool call or output (APS context)
    OPA-->>Heph: allow, redact, transform or deny
    alt denied tool call
        Heph->>Heph: tool error, the agent tries something else
    else other denial
        Heph->>Heph: task fails policy_denied
    end
    Pylon->>OPA: may this model be called
    OPA-->>Pylon: allow or deny
```

**Not built yet:** Themis's pages in Iris, changing a task's output from a policy, pruning versions nothing pins.

## 10. Evaluating an agent version

A developer checks an agent version on a set of cases, for example a newly published one against the one before it (`../kriterion/CLAUDE.md`, `learning.md`).

1. **Evaluators.** The organization keeps LLM judges in Kriterion, in versions: a rubric, a model and a pass threshold.
2. **A suite.** A suite holds cases, each a task brief with acceptance criteria, with judges pinned, in versions.
3. **An evaluation** runs an exact agent version, published or deprecated, on a suite version. Kriterion sends Hephaestus one `task.create` per case and repetition, and Hephaestus pins that version rather than the one published now.
4. **Results.** Kriterion follows the tasks' events, records each judgement, sums up the evaluation and takes its cost from Pylon. An evaluation stops at its `maxCostUsd`, and cancelling it cancels its tasks.

```mermaid
sequenceDiagram
    actor D as Developer
    participant Kriterion
    participant Heph as Hephaestus
    participant Pylon

    D->>Kriterion: evaluate agent version X on suite version Y
    loop each case and repetition
        Kriterion->>Heph: task.create (pinned version X)
        Heph->>Kriterion: judge criteria
        Kriterion->>Pylon: the judge's model call
        Heph-->>Kriterion: task succeeded or failed (event)
    end
    Kriterion->>Pylon: cost of the evaluation's tasks
    Kriterion-->>D: summary per case, pass rate, cost
```

**Not built yet:** Kriterion's pages in Iris (it's an API only), evaluating drafts and skill versions, comparing two evaluations side by side.

## 11. A task that starts from a scaffold

A project member starts a task from files Archeion renders, so the agent builds on a known structure instead of writing it (`archeion.md`, Scaffolds on tasks): a Laravel feature's controller, service and repository, say, or a Slidev presentation with the organization's theme.

1. **The catalog.** The organization's file templates and starter kits are published in Archeion (`pnpm seed` brings the examples).
2. **The task.** In Iris's new-task form (or a task template whose inputs fill the scaffold's parameters), the person picks one, fills in its parameters and where its files go. Hephaestus composes it in Archeion with its own token and pins the exact version and the parameters with their defaults; anything Archeion refuses is refused now.
3. **The run.** Before the agent runs, Hephaestus asks Archeion to render the pinned scaffold with the task's token; Archeion keeps the rendered files as one zip in the task's project in Loculus. Hephaestus fetches it, writes the files into the sandbox (refusing to overwrite files the template says not to) and, in a repository, commits them. The agent's prompt says what was written and to build on it; its commits come after the scaffold's, and the pull request carries both.

```mermaid
sequenceDiagram
    actor P as Project member
    participant Iris
    participant Heph as Hephaestus
    participant Archeion
    participant Loculus

    P->>Iris: new task with a scaffold and parameters
    Iris->>Heph: POST …/tasks (scaffold)
    Heph->>Archeion: POST …/compositions (its own token)
    Archeion-->>Heph: exact version, parameters with defaults
    Heph-->>Iris: task (scaffold pinned)
    Note over Heph: the runner claims it, checks out the repository
    Heph->>Archeion: POST …/renders?as=zip (task token)
    Archeion->>Loculus: the zip, a file of the project (task token)
    Archeion-->>Heph: archive (file ID, SHA-256), conflict modes
    Heph->>Loculus: download the zip (task token)
    Note over Heph: files written into the sandbox, committed as Aether-os
    Note over Heph: the agent runs, told the starting point
```

**Not built yet:** the whole flow with a scaffold in `../e2e/`, a form for the parameters from the template's JSON Schema in Iris (they're JSON for now), and a form for the parameters in Iris like Atlas's for kits.

## 12. A new project from a starter kit

An owner or admin starts a project from a starter kit, so its agents and first files are made from the kit instead of by hand (`archeion.md`, Provisioning plans and Applying plans): a Laravel application with its builder agent, or a Slidev presentation with the organization's theme.

1. **The kit.** In Atlas's **Templates & kits** (or **New project from a kit** on the Projects page), the person opens a kit, chooses a version, fills in its parameters (a form from its JSON Schema), names the new project (or picks an existing one) and, when the kit names none, the agent for its setup task.
2. **The plan.** Atlas asks Archeion for a provisioning plan with the person's token: Archeion composes the kit, checks every resource against its owner's create request, renders the setup task's title and instructions, and keeps the plan: a project step, the kit's agents, and a setup task with the scaffold and its `inputsSha256`. Nothing is made yet; Atlas shows the steps and the files the setup task will write.
3. **Applying it.** The person chooses the service account the setup task runs as and, optionally, a repository; Atlas asks Initium to apply the plan. Initium makes each step with the person's token, recording each result: the project in Polis, the service account made its editor, the repository link in Proxenos, each agent and its first version in Agora (published), then the setup task in Hephaestus, which pins the scaffold (checking it still composes to the plan's `inputsSha256`). A refused step stops the application there with the owner's reason; **Resume** goes on from it.
4. **The setup task** runs as in journey 11: the files are written and committed before the agent runs, and the agent finishes the setup (installs, builds, checks) and opens the pull request.

```mermaid
sequenceDiagram
    actor A as Owner or admin
    participant Atlas
    participant Archeion
    participant Initium
    participant Polis
    participant Proxenos
    participant Agora
    participant Heph as Hephaestus

    A->>Atlas: a kit, its parameters, the project
    Atlas->>Archeion: POST …/provisioning-plans (person's token)
    Archeion-->>Atlas: the plan: steps and files
    A->>Atlas: apply (service account, repository)
    Atlas->>Initium: POST …/plan-applications (person's token)
    Initium->>Archeion: GET …/provisioning-plans/{id}
    Initium->>Polis: POST …/projects
    Initium->>Polis: POST …/projects/{id}/memberships (the service account, editor)
    Initium->>Proxenos: POST …/projects/{id}/repositories
    Initium->>Agora: POST …/agents, …/versions, …/publish
    Initium->>Heph: POST …/tasks (scaffold, inputsSha256)
    Heph->>Archeion: POST …/compositions (its own token)
    Initium-->>Atlas: completed (or stopped at a step)
    Note over Heph: the setup task runs as in journey 11
```

**Since built:** teams and automations in a plan, Kerykes telling the person when an application stops, Initium's onboarding offering starter kits (with a GitHub step before the project, so its kit can have a repository), repositories created by Proxenos. The whole flow in `../e2e/` covers it without a repository.

## 13. Exporting, then deleting an organization

An organization that leaves Aether-os takes a copy of its data first, then deletes itself (`export.md`, `deletion.md`). Both are for its owners only, people only, and both ask for a fresh sign-in.

1. **Asking for the export.** In Atlas's **Settings**, an owner chooses **Export the organization's data**. If they signed in more than 5 minutes ago, Atlas first sends them through **Confirm it's you** (Pistis's `/auth/reauthenticate`). Polis creates the export (`requested`, at most one running and three a day) and publishes `organization-export.requested`.
2. **Every service writes its part.** Each exporting service reads its rows for the organization in one snapshot (Krepis's `TenantExportModule`: the purge's tables, columns named like secrets and those in `exportExclude` left out) and writes them as JSON Lines into a zip. It uploads the zip to Loculus as an organization file with its own `files:manage` token, then publishes `tenant-export.completed`. Loculus also adds the bytes of the organization's files, in zips of at most 2 GiB.
3. **Putting it together.** Polis follows the parts as they report, and Atlas shows "Being written: N of M services". Once every service in `ORGANIZATION_EXPORTING_SERVICES` has reported, Polis writes the manifest, marks the export `ready` and publishes `organization-export.ready`. Kerykes tells whoever asked, in the inbox and by email (no links to the files). A service that fails, or doesn't answer within 24 hours, fails the whole export, and its parts are deleted.
4. **Downloading.** **Download** (with a fresh sign-in again) gives the manifest and every part as signed links from Loculus, valid for 15 minutes. Each download is recorded in the audit log (Mnemon). The files are deleted after 7 days.
5. **Deleting the organization.** Under **Delete this organization**, which points to the export as the organization's only copy, the owner types the slug. The organization becomes `deleting`: writes are refused, its tasks are cancelled, its automations are held and its workflow runs are cancelled, and every owner is emailed. During the 30-day grace period an owner can **keep** it, which cancels the deletion.
6. **The purge.** After the grace period Polis publishes `organization.deleted`. Every service deletes what it keeps for the organization (Krepis's `TenantPurgeModule`; Proxenos first uninstalls the GitHub App) and reports `tenant-purge.completed`. Polis deletes its own rows last and keeps a tombstone.

```mermaid
sequenceDiagram
    actor O as Owner
    participant Atlas
    participant Pistis
    participant Polis
    participant S as Every exporting service
    participant Loculus
    participant Kerykes

    O->>Atlas: Export the organization's data
    Atlas->>Pistis: Confirm it's you (when the sign-in is older than 5 minutes)
    Atlas->>Polis: POST …/organizations/{id}/exports
    Polis-->>S: organization-export.requested
    S->>Loculus: POST …/organizations/{id}/files, signed PUT, complete (its own token)
    S-->>Polis: tenant-export.completed (file, sha256, rows)
    Note over Loculus: Loculus adds the files' bytes too
    Polis->>Loculus: the manifest, as one more file
    Polis-->>Kerykes: organization-export.ready
    Kerykes->>O: Your export is ready (inbox and email)
    O->>Atlas: Download
    Atlas->>Polis: GET …/exports/{exportId}/download
    Polis->>Loculus: signed download URLs (15 minutes)
    Atlas-->>O: the manifest and parts
    O->>Atlas: Delete this organization (its slug)
    Atlas->>Polis: POST …/organizations/{id}/delete
    Polis-->>Kerykes: organization.deletion-requested (owners emailed)
    Note over Polis: 30 days to keep it
    Polis-->>S: organization.deleted
    S-->>Polis: tenant-purge.completed
    Note over Polis: its own rows last, a tombstone kept
```

**Not built:** an import, exporting one project on its own, and a stable format per resource rather than each service's tables (`export.md`, Decisions to make). A single file over about 4 GiB fails Loculus's part (no ZIP64). The browser suite asks for an export, follows it and downloads it; the deletion itself is covered by Polis's and every service's tests.
