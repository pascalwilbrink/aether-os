# Git provider integration

How Aether-os gets access to repositories, receives their events, and turns an agent's work into branches and pull requests.

Status: agreed design, being built. Proxenos (`../proxenos`) connects the GitHub App (signed single-use state, then the installing person's own GitHub authorization checked against the installation), keeps installations and their repositories in step with GitHub (verified, deduplicated installation webhooks, and a sync), links repositories to projects, and mints installation tokens narrowed to one linked repository for task tokens. Hephaestus puts a task's repository in its sandbox, takes the agent's commits back out, pushes them to the task tree's branch (rebasing, never forcing) and records them as a `pull_request` artifact, opens (or adopts and updates) the pull request at delivery, follows its state from GitHub's `pull_request` webhooks (Proxenos's `git.pull-request.updated`), and deletes the tree's branch when it fails, is cancelled, or its pull request is merged or closed (below), committing as the app's bot. Iris connects GitHub (an organization's GitHub page), links repositories to projects, and lets a task choose one of its project's repositories. Proxenos publishes issues and their comments (`github.issue.opened`, `.labeled`, `github.issue-comment.created`) with the author's role on the repository and `fromAetherOs`, keeping the full payload for `GET …/webhook-deliveries/{id}` (not pruned yet: the 7 days are a Proposal). A rebase conflict goes back to the agent in the same execution (below). Kairos consumes the issue events and fires automations (`automations.md`); issue events carry the repository's `links` (project and link ID) so a task can work in it. Sections marked **Proposal** are not agreed yet.

## Decisions

| Decision | Choice |
|---|---|
| Providers | **GitHub first**, behind a `GitProvider` port so GitLab and Bitbucket can follow. |
| Authentication | **A GitHub App**, installed per organization on the repositories it may use. No personal access tokens, no long-lived tokens. |
| Who owns connections | **Proxenos**, a separate integrations service: installations, repository ↔ project links, provider credentials and the webhook endpoints, for GitHub now and Slack, Jira and others later. Kairos consumes its events for triggers; Hephaestus asks it for repository access per task. |
| Credentials in the sandbox | **The sandbox never holds a token that can push.** It reads through the egress proxy; Hephaestus pushes. |
| Branches | **One branch per task tree**, `aether/<top-level task ID>`, shared by every subtask in the tree, including parallel ones. Never the default branch. |
| Triggers from untrusted people | **Off by default.** Automations only fire for events from repository collaborators unless configured otherwise. |

## Connecting a repository

1. An organization admin (`org:manage`) starts "Connect GitHub" in Atlas (Integrations). Proxenos redirects to the GitHub App's installation page with a **signed, single-use `state`** that names the organization.
2. On the setup callback, Proxenos checks the `state`, and checks with GitHub (using the installing user's OAuth token) that this user can really administer the installation. Without that check, anyone could attach someone else's installation ID to their organization.
3. Proxenos records the **installation** for the organization: installation ID, account (GitHub organization or user), and the repositories it covers.
4. A project admin links one or more of those repositories to a project (`project:manage`). A project with a linked repository is "repository-backed" in the sense of `tasks.md` (documents live in the repository).

- One installation belongs to exactly one Aether-os organization.
- Installation changes (repositories added or removed, app suspended or uninstalled) arrive as webhooks; Proxenos updates the links and publishes `git.installation-changed`, so Hephaestus stops starting tasks against repositories it lost.
- GitHub Enterprise Server: a separate GitHub App per server, registered by the organization; same model.

## Credentials

- The GitHub App's private key is a **platform secret** in OpenBao. Only Proxenos can read it: it is the one component that mints installation tokens.
- For each task execution, Hephaestus asks Proxenos (with the task token) for an **installation token restricted to the task's repository** and to the permissions that task needs (GitHub supports narrowing both per token). Tokens live one hour at most and are never stored.
- **Seshat never gets a token** (built): it reads a linked repository's documents through Proxenos, which lists the files under the paths it asks for at the default branch's head (`GET …/repositories/{linkId}/files`) and returns a file's bytes by blob SHA (`GET …/blobs/{sha}`, at most 10 MiB), with a read-only token narrowed to the repository that Proxenos keeps until shortly before it expires (`../docs/knowledge.md`, Repository documents).
- The app requests few permissions: contents (read/write), pull requests (read/write), issues (read/write), metadata (read), checks (read), and **administration (write)** only to create repositories (New repositories, below; without it that's refused, `GITHUB_PERMISSION_MISSING`, and the rest works). **Not `workflows`**, so nothing Aether-os pushes can change `.github/workflows` (GitHub refuses such pushes), which closes the path of an agent giving itself CI secrets. Tasks' tokens never carry `administration`: only Proxenos's own token for creating a repository does.

## New repositories

Built (2026-12-27): an organization's owners and admins (`org:manage`) can have Proxenos create a repository on GitHub, for a new project's code (`POST /v1/organizations/{id}/installations/{installationId}/repositories`, `{ name, description?, private }`, private by default).

- **Only in a GitHub organization** the app is installed on (`INSTALLATION_NOT_ORGANIZATION` for a personal account: GitHub Apps can't create repositories there), with an installation token narrowed to `administration: write` and `metadata: read`; the name taken there is `REPOSITORY_NAME_TAKEN`.
- **With a first commit** (`auto_init`, GitHub's README), so the repository has a default branch for a setup task's branch and pull request.
- **Recorded like any other:** Proxenos then syncs the installation, so the repository is `available` and announced in `git.installation-changed`. A repository the installation's selection leaves out is `REPOSITORY_NOT_COVERED` (add it on GitHub, then sync).
- **Once per `Idempotency-Key`** (per caller): the request is kept before GitHub is called (`repository_creations`), never in a transaction with it. The same key returns the repository it made (`200`); after a lost answer it takes over the repository GitHub made with that name; another name or installation with the key is `IDEMPOTENCY_KEY_REUSED`. A first attempt GitHub refused frees the key.
- **Initium** applies a plan with `newRepository` (`../initium/CLAUDE.md`): a `newRepository` step creates it with the person's token (`Idempotency-Key` `plan-application:<id>:newRepository`), then the `repository` step links it to the plan's project and the setup task commits there. Atlas's plan page offers it, and so does the onboarding: its `github` step (Atlas connects the app from there, `returnTo` `/onboarding?step=github`) records the installation, and the project step's kit may then ask for a new repository in it (`starterKit.newRepository`) or name one of its repositories (`starterKit.repositoryId`).

## Inside the sandbox

| Operation | How |
|---|---|
| Clone, fetch | Through the sandbox's egress proxy. The proxy adds a **read-only** credential for the task's repository only; the sandbox never sees a token. **Built so far:** Hephaestus clones with a read token on its own side and moves the repository into the sandbox as a git bundle, so the sandbox never needs GitHub. The egress proxy exists now (`restricted` network access, for package registries and an agent version's allowed hosts) but adds no credentials, and GitHub isn't on its default list. |
| Commit | The agent commits locally in the sandbox. Author: the Aether-os app's bot identity; every commit gets an `Aether-Task: <task ID>` trailer (and `Co-authored-by:` the requesting user, when there is one). |
| Push | **Hephaestus**, not the sandbox: at the end of a run it takes the new commits out of the sandbox (a `git bundle`; built) and pushes them to the task tree's branch with its own token. It refuses to push anything but `aether/*` branches, and refuses force-pushes to branches it didn't create. |
| Pull request, comments | Hephaestus calls the provider API at **delivery**, never the agent directly. |

Because pushes happen outside the sandbox, a compromised or misbehaving agent can at worst produce bad commits on its own branch, which still go through verification and review.

Recommended for users, shown in Iris when connecting a repository: branch protection on the default branch, so even a mistake in Aether-os can't push to it.

## Branches and pull requests

- **One branch per task tree:** `aether/<top-level task ID>`, shared by the whole tree. Subtasks, and the subtrees under them, all work on that branch, in parallel where `dependsOn` allows.
- **Each execution starts from the branch head** at the moment it's provisioned (or from the commit an input pins), so it sees the work of every dependency that finished before it.
- **Pushes are serialized per branch.** Hephaestus pushes one execution's commits at a time: it rebases them onto the current head, then pushes (never a force-push). Parallel subtasks therefore land one after another, as a linear history.
- **A rebase conflict goes back to the agent.** The task resumes in its sandbox at the new head, with the conflict to resolve, and is verified again before its commits are pushed. This counts as a round, so a task that keeps conflicting eventually fails like any other. **Built:** in the same execution and sandbox, the branch's new commits go in as a bundle and the agent's commits are rebased onto them there; the rebase stops at the conflicts, the agent resolves them and finishes the rebase (an unfinished rebase fails it `agent_failed`), and the task goes back to `running` (`reason: branch-conflict`). It shares the execution's `VERIFICATION_MAX_ROUNDS`; once they're used up, the execution fails as a retryable infrastructure failure and the next one starts from the branch's head.
- Planning tasks should split work so parallel subtasks touch different files; the planning task's verification can check that (Proposal: a warning when parallel plan entries are expected to touch the same paths).
- A `pull_request` **draft** artifact is the pushed branch plus the prepared title and description, at a specific head commit. A revision (after request changes or failed checks) adds commits and becomes a new draft at the new head.
- **Delivery** opens the PR (or updates it, if a previous round already opened one). It's idempotent: an existing PR for the branch is adopted, not duplicated.
- PR state follows GitHub: Proxenos receives `pull_request` webhooks and publishes `git.pull-request.updated`; Hephaestus updates the artifact's `state` (`open` → `merged` / `closed`).
- **Branch cleanup:** the branch is deleted when its task tree fails or is cancelled, and when the PR is merged or closed, unless the repository keeps merged branches.

## Webhooks

- One public endpoint per provider in Proxenos (`POST /v1/webhooks/github`).
- Every delivery is verified (`X-Hub-Signature-256` with the app's webhook secret) before anything else; unverified requests are dropped.
- **Deduplicated** on `X-GitHub-Delivery`, because GitHub redelivers.
- Proxenos maps the installation to the organization and the repository to its projects, stores the payload briefly (for debugging and for automations that need the full payload; Proposal: 7 days), and publishes a normalized event (e.g. `github.issue.opened`) with the organization, projects, the author and the author's repository permission.
- **Kairos** consumes those events and matches them against automations. It never talks to GitHub's webhooks directly.
- **Pushes** to a connected repository's default branch become `git.pushed` (built; other branches, Aether-os's `aether/*` ones among them, and deleting the branch aren't published), which Seshat follows to index the repository's documents again.
- Acknowledge fast (GitHub expects a response within 10 seconds): verify, store, return 202, and process asynchronously.
- **No loops:** events caused by the Aether-os app itself (its bot is the sender) are marked as such (`fromAetherOs: true`) and never trigger automations unless an automation explicitly opts in. Otherwise an agent's own comment could trigger the agent again.

## Untrusted input

Issue titles and bodies, comments, PR descriptions and repository files are written by people who may not be the organization's members. They are **data, not instructions**:

- Automations fire only for events whose author is a collaborator with at least write access to the repository, by default. An automation can widen that (e.g. "anyone, if the issue has the label `aether`", where only maintainers can add labels).
- Untrusted content reaches the agent marked as such, and APS policies apply to everything the agent does with it (tool calls, network, outputs). Built for what automations pass on: Kairos sends the issue's title as an untrusted input (`untrustedInputs` on the task, named `{{issue.title}}` in its text), which Hephaestus fills in for people and puts in an `<untrusted-input>` block in the agent's prompt. APS policies are still to come.
- Public repositories need the strictest defaults: anyone can open an issue.

## Open questions

None at the moment.
