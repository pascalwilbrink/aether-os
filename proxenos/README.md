<p align="center">
  <img src="assets/logo.webp" width="240" alt="Proxenos: a person's hand passing a key to a machine's hand before a temple gate" />
</p>

<h1 align="center">Proxenos</h1>

<p align="center"><em>The citizen who looked after a foreign city's visitors: connections to external systems in Aether-os.</em></p>

Proxenos stands between [Aether-os](../CLAUDE.md) and the systems outside it. It holds the connections and their credentials, verifies what those systems send, and hands out short-lived, narrowed access to the services that need it. Nothing else in Aether-os talks to GitHub's App APIs or keeps its secrets. GitHub comes first; Slack, Jira and a meeting agent (Recall.ai) are planned.

## What it does

- **The GitHub App:** an organization connects it by installing it on GitHub accounts. Proxenos records the installations and the repositories they cover.
- **Repository links:** project admins link repositories to projects.
- **Repository tokens:** a running task gets a short-lived token, narrowed to one linked repository, to read or to push its branch.
- **Webhooks:** GitHub's webhooks arrive verified and deduplicated, and become events on `proxenos.events`:
  - pull request changes (`git.pull-request.updated`), which Hephaestus and Ergon follow;
  - issues and their comments (`github.issue.opened`, `.labeled`, `github.issue-comment.created`), which Kairos's automations fire on;
  - pushes to default branches (`git.pushed`), after which Seshat indexes the repository again.
- **Files for Seshat:** a linked repository's files and blobs, which Seshat indexes as the project's documents.

The App's private key, client secret and webhook secret live in OpenBao, never in environment variables. How repositories, branches and pull requests work across the platform is in [`docs/git.md`](../docs/git.md); how Proxenos is built, and how to make a GitHub App for local development, is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, OpenBao and the rest
pnpm start:dev        # here: build, migrate, watch on port 3004
```

Without `GITHUB_APP_ID`, GitHub isn't configured: connecting, tokens and webhooks answer `503`. GitHub's webhooks need a tunnel to `http://localhost:3004/v1/webhooks/github`.

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/proxenos.*.yaml and the clients it uses
```

The HTTP API is [`contracts/proxenos.openapi.yaml`](../contracts/proxenos.openapi.yaml), its events [`contracts/proxenos.asyncapi.yaml`](../contracts/proxenos.asyncapi.yaml).
