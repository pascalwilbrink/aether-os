<p align="center">
  <img src="assets/logo.webp" width="240" alt="Episteme: an open book with a glowing seal, framed by laurel" />
</p>

<h1 align="center">Episteme</h1>

<p align="center"><em>Knowledge that has been examined and can be relied on: knowledge governance in Aether-os.</em></p>

Episteme is [Aether-os](../CLAUDE.md)'s canonical record of what an organization knows: its policies, procedures, runbooks, handbooks and the like. For each piece of knowledge it records which version is authoritative now, who is accountable for it, where it applies and how it was reviewed. Seshat stays the layer that indexes it and finds it again, for people and agents.

## What it does

- **Knowledge resources:** policies, procedures, runbooks, handbooks and other types. Each belongs to the organization, a project or a department, and keeps an identity that outlives any one version or file.
- **Versions in Markdown:** a draft is edited, then submitted, reviewed and published, and later superseded. Published versions never change, and any earlier version can be restored or compared with another.
- **Review:** one approval from one of the resource's approvers. People approve and publish; agents draft.
- **Stewards:** the people accountable for a resource (Polis persons), with at least one owner.
- **Scopes:** the departments, teams and projects a resource applies to.
- **An audit** of every governance change, and **events** for each one (`episteme.events`).
- **Indexing:** every published version is indexed in Seshat where it belongs, and Seshat's answer is kept on the version.

Permissions are `org:knowledge:*` for the organization's and departments' resources, and the project's `knowledge:*` for a project's. Attachments, scheduled reviews and expiry, taxonomy, relationships and the UI come next. The design, its decisions and its open questions are in [`CLAUDE.md`](CLAUDE.md); how Seshat indexes the knowledge is in [`docs/knowledge.md`](../docs/knowledge.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3014
```

```bash
pnpm test             # unit tests: the lifecycles, stewardship and diffs
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/episteme.*.yaml and the clients it uses
```

The HTTP API is [`contracts/episteme.openapi.yaml`](../contracts/episteme.openapi.yaml), its events [`contracts/episteme.asyncapi.yaml`](../contracts/episteme.asyncapi.yaml).
