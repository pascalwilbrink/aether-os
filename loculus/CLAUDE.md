# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loculus

Loculus is the Aether-os service for **files** (see `../CLAUDE.md` and `../docs/files.md`); a *loculus* (Latin) is a small compartment or niche. It keeps each project's files in S3-compatible storage (RustFS locally, AWS S3 or another in production) and issues **signed URLs** to upload and download them: the bytes go straight between the client and the storage, never through Loculus. Hephaestus keeps agents' files here (file artifacts, with the task's token), Iris downloads them, and Seshat reads the ones registered as knowledge documents. Uploads are refused in suspended organizations and archived projects (Loculus asks Polis), and files never completed are swept. Planned: uploads and previews in Iris, retention, events, multipart uploads.

It follows `../docs/engineering.md` like Kerykes: NestJS 12 (ESM, TypeScript 6), controller → service → TypeORM repository with mappers, Zod DTOs generated from the spec, Postgres with migrations, tests against Postgres and RustFS in containers. It consumes Polis's access changes over RabbitMQ (below) and publishes nothing yet.

## Commands

```bash
pnpm install                   # from the workspace root (../)
pnpm env:sync                  # at the root (../), once `cp .env.example .env` there; then `docker compose up -d` in ../ for Postgres, RabbitMQ and RustFS
pnpm start:dev                 # build, run migrations, then watch mode on $PORT (default 3007)
pnpm build
pnpm lint
pnpm format
pnpm generate:api              # libs/core/src/api/generated from ../contracts/loculus.openapi.yaml

pnpm migration:run             # on dist/: build first
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it and add it to migrations/index.ts

pnpm test                      # unit tests (libs/**/*.spec.ts): configuration, Content-Disposition
pnpm test:e2e                  # test/*.e2e-spec.ts against Postgres, RabbitMQ and RustFS; needs Docker
```

## Configuration

Validated at startup (`libs/core/src/config/env.ts`, `loculusConfigModule()`); locally from `.env`: `DATABASE_URL`, `RABBITMQ_URL`, `OUTBOX_RELAY_INTERVAL_MS` (1000; Loculus publishes nothing yet), `PORT` (3007), `PISTIS_ISSUER` (and `PISTIS_JWKS` in tests), `PISTIS_CLIENT_ID` (`loculus`) and `PISTIS_CLIENT_SECRET` (Loculus's own client in Pistis, `platform:read`; `loculus-dev-secret` outside production), `POLIS_URL`. Storage: `S3_ENDPOINT` (the S3 API Loculus calls; left out for AWS), `S3_PUBLIC_ENDPOINT` (the S3 API clients reach with signed URLs, since a signature covers the host; `S3_ENDPOINT` by default), `S3_REGION` (`us-east-1`), `S3_BUCKET` (`loculus`), `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (both or neither; neither uses the SDK's default credentials, e.g. an IAM role), `S3_FORCE_PATH_STYLE` (false; true for RustFS and MinIO), `S3_CREATE_BUCKET` (false; true locally: the bucket is made at startup if it's missing). Limits: `FILE_MAX_BYTES` (100 MiB), `UPLOAD_URL_TTL_SECONDS` (900), `DOWNLOAD_URL_TTL_SECONDS` (300), `PENDING_FILE_TTL_HOURS` (24: a file still pending after that is deleted), `PENDING_FILE_SWEEP_INTERVAL_MS` (15 minutes; 0 turns the sweep off).

**Rate limits** (`../docs/api.md`, Rate limiting): Krepis's `RateLimitModule`, counted in Loculus's database (`rate_limit_windows`, migration `RateLimitWindows`); platform services' own tokens are never limited. Named limits (`RATE_LIMITS` in `@loculus/core`): declaring files (`files.create`, 300 a minute per caller; `files.create.organization`, 3,000 per organization); everything else `RATE_LIMIT_DEFAULT` (1,200 a minute per caller). Tests: `test/rate-limits.e2e-spec.ts`. `RATE_LIMITS` changes them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.

## Architecture

`src/` is the app shell, code lives in libraries under `libs/`, aliased `@loculus/<name>`. Dependency graph: `core` ← `tenancy` ← `files`. Every entity is listed in `src/database/entities.ts`.

- **`core`:** configuration, database, Krepis re-exported, Loculus's API types and Zod schemas (`../contracts/loculus.openapi.yaml`), Polis's generated HTTP client (`clients/polis`).
- **`tenancy`:** `TenancyService.assertAcceptsUploads(organizationId, projectId | null)`: asks Polis (`PolisClient` → `HttpPolisClient`, the generated client with Loculus's own token, `ServiceTokens`, a refused token renewed once, a GET retried once on a network error, 5-second timeout) for the organization and the project (only the organization for its own files): one Polis doesn't know is a 404, `ORGANIZATION_SUSPENDED` and `PROJECT_ARCHIVED` are 409s, Polis not answering is a 503. No copy of their state is kept.
- **`files`:**
  - `FilesController` (`/v1/organizations/{organizationId}/projects/{projectId}/files`; Krepis checks the token's organization and the permission in the project: `file:write` to create, renew an upload, complete and delete, `file:read` to list, read and download; a task token only reaches its own project). Reading one file and downloading it also accept a platform service's own token with `platform:read` (`@PlatformAccess`): Seshat reads the documents it indexes that way.
  - `OrganizationFilesController` (`/v1/organizations/{organizationId}/files`, every route `@PlatformAccess('files:manage')`: platform services' own tokens only, never a person's or a task's): an organization's own files, outside any project (`project_id` null, migration `OrganizationFiles`; the object key `orgs/{organizationId}/files/{id}`): create, read, renew an upload, complete, download, delete, as for a project's. The service checks the person's access itself first: Episteme keeps its attachments here. A suspended organization's own files are still taken (only a project's uploads are refused), so it can still be exported. **Its part of an export** (`../docs/export.md`): Krepis's `TenantExportModule` with `LocalOrganizationFiles`, which keeps the part among the organization's files as Loculus itself (`files:manage`), without calling its own API.
  - `FilesService`: `create` (over `FILE_MAX_BYTES` is `FILE_TOO_LARGE`; then Polis's check, as `upload` and `complete` of a pending file do: reading, downloading and deleting aren't checked; the row `pending` with a new UUIDv7 and the object key `orgs/{organizationId}/projects/{projectId}/files/{id}`, never the file's name, and a signed upload), `upload` (a fresh one while pending, else `FILE_NOT_PENDING`), `complete` (`ObjectStorage.inspect`: nothing there, another size or another SHA-256 is `FILE_UPLOAD_INCOMPLETE` and it stays pending; else `available` with `completedAt`; idempotent), `download` (available only, else `FILE_NOT_AVAILABLE`), `delete` (the object, then the row; idempotent), `list` (newest first, `?status=`, `findPage`). Everything is looked up within the route's organization and project, so another project's file is a 404. The storage not answering is a 503.
  - `ObjectStorage` (abstract) → `S3ObjectStorage` (AWS SDK v3; one client for Loculus's own calls, one for signing with the public endpoint; the SDK's automatic checksums off, since S3-compatible stores don't all take them): `signUpload` signs a `PUT` with `content-type`, `content-length` and `x-amz-checksum-sha256` (kept as a header, `unhoistableHeaders`), so the store refuses any other bytes; `signDownload` signs a `GET` with `response-content-disposition` from `attachment(fileName)` (`content-disposition.ts`, unit-tested: an ASCII `filename` and the exact `filename*`), so a file is never shown inline from the storage's origin; `inspect` (`HeadObject` with the stored SHA-256, or the bytes hashed when the store keeps none); `delete`; `ensureBucket`. 404s are "not there"; anything else is `StorageUnavailableError`.
  - `PendingFileSweeper`: every `PENDING_FILE_SWEEP_INTERVAL_MS`, `sweep()` deletes files still pending `PENDING_FILE_TTL_HOURS` after they were declared (`FilesService.deletePendingBefore`, 100 at a time: the row first, only while it's still pending, so a file completed at that moment keeps its bytes; then the object. One that can't be deleted is logged and left behind; the store not answering stops the sweep until the next round).
  - `file.entity.ts`: `files` (`size_bytes` a `bigint` read as a number, `status` checked, indexes for both list orders and `ix_files_pending_created`, pending files by age, for the sweep).
- **Access changes** (`src/app.module.ts`; `../docs/identity.md`, Revocation): Krepis's `EventsModule` consumes Polis's `membership.revoked`, `.role-changed` and the project memberships' (`ACCESS_CHANGE_EVENTS`, queue `loculus.polis-events`, through the `inbox`, with retries and dead-lettering; `publish: []`), and `AccessChangesModule` keeps each principal's latest change (`access_changes`, migration `AccessChanges` with the `outbox` and `inbox`), so a token issued before it is refused with `403 ACCESS_CHANGED`: a member removed from an organization or project can't upload or download its files with the token they had. RabbitMQ down doesn't stop Loculus serving files (the health check isn't required); changes then arrive late.
- **Health:** `/health` checks the database, RabbitMQ (not required) and the object store (`storage`: `ObjectStorage.ping`, `HeadBucket` on the bucket; required), and Pistis and Polis (`../docs/engineering.md`, Health checks).

## Tests

`test/global-setup.ts` starts Postgres, RabbitMQ and RustFS (`test/storage.ts`: `rustfs/rustfs:1.0.5`, the compose version, with the test bucket), applies the migrations and fails if the entities differ from them; `test/app.ts` builds the app with tokens from the run's `TestTokens` (`asMember`, `asTask`: a service account's task token for one project) and `FakePolis` (`test/fake-polis.ts`: everything active unless a test marks an organization `suspended`, a project `archived` or either `unknown`). `test/uploads.e2e-spec.ts` covers the refusals and the sweep (with real objects in RustFS). `test/access-changes.e2e-spec.ts` publishes Polis's events to RabbitMQ and checks that older tokens are refused, also by a second instance on the same database (`createApp(…, { keepData: true })`). `test/files.e2e-spec.ts` uploads real bytes through the signed URLs (and tampered ones, which the store refuses), completes, downloads and deletes, checks permissions and projects, and a store that doesn't answer.
