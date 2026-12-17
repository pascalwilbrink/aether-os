<p align="center">
  <img src="assets/logo.webp" width="240" alt="Loculus: a locked chest in a niche between two columns" />
</p>

<h1 align="center">Loculus</h1>

<p align="center"><em>A small compartment, a niche: files in Aether-os.</em></p>

Loculus keeps each project's files in [Aether-os](../CLAUDE.md), in S3-compatible storage: RustFS locally, AWS S3 or another in production. It issues **signed URLs** to upload and download them, so the bytes go straight between the client and the storage, never through Loculus. Other services keep a file's ID, never a URL, and ask for a fresh one when they need the file.

## What it does

- **Uploads in three steps:** declare a file (its name, type, size and SHA-256), `PUT` it to the signed URL, then complete it. The storage refuses any other bytes, and completing checks that the right ones arrived.
- **Downloads** through a signed URL, always as an attachment, never shown inline from the storage's origin.
- **Listing, reading and deleting** a project's files, with `file:read` and `file:write` in the project. A task's token reaches only its own project's files, and Seshat reads the documents it indexes with its own token.
- **Tenancy:** uploads are refused in suspended organizations and archived projects (Loculus asks Polis). A member whose access was removed can't use the token they had.
- **Sweeping:** files declared but never completed are deleted after a day.

Hephaestus keeps agents' files here (file artifacts, and the input files Iris uploads for a task), Iris downloads them, and Seshat indexes the ones registered as knowledge documents. Previews in Iris, retention, events and multipart uploads come next. The design is in [`docs/files.md`](../docs/files.md); how Loculus is built and configured is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, RustFS and the rest
pnpm start:dev        # here: build, migrate, watch on port 3007
```

Locally the files are in RustFS (S3 API on `localhost:9100`, console on `localhost:9101`, `loculus` / `loculus-dev-secret`).

```bash
pnpm test             # unit tests
pnpm test:e2e         # against Postgres, RabbitMQ and RustFS in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/loculus.openapi.yaml
```

The HTTP API is [`contracts/loculus.openapi.yaml`](../contracts/loculus.openapi.yaml). Loculus publishes no events yet.
