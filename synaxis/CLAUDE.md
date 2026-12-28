# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Synaxis

Synaxis is the Aether-os service for **meetings and conversations** (see `../CLAUDE.md` and the design, `../docs/synaxis.md`). A *synaxis* is a gathering, an assembly. Step 1 is built: meetings in a project or in the organization (then perhaps a department's or a team's), their participants (persons, guests, agents, a council), agenda, context and channels (calls on other platforms), the organization's meeting settings, the lifecycle, events, and each meeting's live stream. Bots, recordings, transcripts, Hephaestus sessions as channels and knowledge from meetings are the design's later steps. Its frontend is only in Iris (its Meetings pages and the organization's meeting settings page).

It follows `../docs/engineering.md` like the other services: NestJS 12 (ESM, TypeScript 6), controller → service → TypeORM repository with a mapper, Zod DTOs generated from the spec (`../contracts/synaxis.openapi.yaml`), events from `../contracts/synaxis.asyncapi.yaml`, Postgres with migrations, and tests against Postgres and RabbitMQ in containers.

## Commands

```bash
pnpm install                   # from the workspace root (../)
pnpm env:sync                  # at the root (../), once `cp .env.example .env` there; then `docker compose up -d` in ../
pnpm start:dev                 # build, run migrations, then watch mode on $PORT (default 3021)
pnpm build
pnpm lint
pnpm format
pnpm generate:api              # libs/core/src/api/generated, clients/polis/generated and events/generated from ../contracts

pnpm migration:run             # on dist/: build first
pnpm build && pnpm migration:generate src/database/migrations/<Name>   # then review it and add it to migrations/index.ts

pnpm test                      # unit tests: the lifecycle, call links
pnpm test:e2e                  # test/*.e2e-spec.ts against Postgres and RabbitMQ; needs Docker
```

## Configuration

Validated at startup (`libs/core/src/config/env.ts`, `synaxisConfigModule()`); locally from `.env`:

- `DATABASE_URL`, `RABBITMQ_URL`, `OUTBOX_RELAY_INTERVAL_MS`, `PORT` (3021).
- `PISTIS_ISSUER` (and `PISTIS_JWKS` in tests), `PISTIS_CLIENT_ID` (`synaxis`) and `PISTIS_CLIENT_SECRET`: Synaxis's own client, `platform:read`, for Polis.
- `POLIS_URL`: organizations, projects, persons, departments and teams.
- `MEETING_STREAM_POLL_MS` (500; 0 turns the poller off, as the tests do), `MEETING_CHANGES_RETENTION_HOURS` (24).
- `RATE_LIMIT_DEFAULT` (600 a minute per caller), `RATE_LIMITS`, `TRUST_PROXY`.

## Architecture

`src/` is the app shell; the code lives in `libs/`, aliased `@synaxis/<name>`. The dependency graph is `core` ← `tenancy` ← `meetings`.

- **`core`:** configuration, the database, Krepis re-exported, Synaxis's API types and Zod schemas, Polis's generated client, and its events (`SynaxisEvents`, `SYNAXIS_PUBLISHED_EVENTS`).
- **`tenancy`:** Polis asked with Synaxis's own token (`HttpPolisClient`): whether the organization and project accept writes, active departments and teams, and persons (name, email address, linked user).
- **`meetings`:**
  - `/v1/organizations/{organizationId}/meetings`: list (`projectId`, else the organization's own; `status`, `from`, `to`; soonest first by `sortAt`, the scheduled start or the creation, keyset-paginated with Krepis's cursors bound to the filters), create (optional `Idempotency-Key`: `200` with the first meeting for a repeat), read, `PUT` (the content; `If-Match`), `POST …/transitions` (`start`, `end`, `cancel`: `domain/meeting-transitions.ts`, pure and tested exhaustively; starting makes the pending channels live, ending or cancelling ends them), `POST …/participants`, `PUT`/`DELETE …/participants/{id}`, `POST …/channels`, `DELETE …/channels/{id}`; each change answers with the whole meeting and its `ETag`.
  - **Access** (`MeetingAccess`): routes check `org:read`; a project's meetings need `meeting:read` / `meeting:manage` there, the organization's own `org:meeting:read` / `org:meeting:write`, never with a token limited to one project. Writes ask Polis whether the organization and project accept them.
  - **Rules** (`MeetingsService`): an ended or cancelled meeting changes no more (`MEETING_CLOSED`); a project's meeting has no department or team, the organization's are checked with Polis (`400`); the content (`meeting-content.ts`: an end after the start, an IANA time zone, agenda keys and context once); `retention` (`transcript` ⊆ `audio` ⊆ `video`) at most the organization's `maxRetention`, which is the default (`MEETING_RETENTION_EXCEEDED`). Participants: a `person` is one of Polis's (name, email and linked user's `sub` copied), a `guest` (name, email lowercased) only with `externalParticipants` (`MEETING_EXTERNAL_NOT_ALLOWED`), an `agent` or `council` by ID with a name (not checked against Agora yet), each once, at most one council and 200 (`MEETING_PARTICIPANT_INVALID`, `MEETING_LIMIT`). Removing one marks it `removed` (adding it again brings the row back); `organizer` is never set or removed by hand. Channels: `external_call` with an `https` link without credentials, its platform read from the host (`domain/call-platform.ts`), once each, at most 5 (`MEETING_CHANNEL_INVALID`).
  - **Settings** (`MeetingSettingsService`, `/v1/organizations/{organizationId}/meeting-settings`): read by anyone in the organization, changed with `org:meeting:settings` (`If-Match`; version 0 until first changed): `maxRetention` (`transcript`), `externalParticipants` (false), `botName` (`Aether-os notes`).
  - **Events** (`synaxis.events`, in each change's transaction): `meeting.created`, `.changed`, `.started`, `.ended`, `.cancelled`, `meeting.participant-added`, `.participant-removed` (IDs, kinds and roles; never guests' names or addresses), `meeting-settings.changed` (the organization is the aggregate).
  - **Streams** (`MeetingChangesService`, `MeetingStreamController`): every change also writes the meeting as it is to `meeting_changes` in its transaction; one poller per instance (`MEETING_STREAM_POLL_MS`) reads new rows in ID order and hands them to the streams open on it, and deletes rows older than `MEETING_CHANGES_RETENTION_HOURS`. `GET …/meetings/{id}/stream` (`text/event-stream`, not rate-limited): the meeting as it is, then `event: meeting` with the change's `id`; `Last-Event-ID` resumes with what was missed (still kept) instead; a comment every 15 s keeps it open.
  - Entities: `meetings` (`scope_id`: the project, or the organization), `meeting_participants` and `meeting_channels` (cascading with their meeting), `meeting_settings`, `meeting_changes`.
- **Access changes and deletions:** Polis's access changes (`AccessChangesModule`) and `organization.deleted` / `project.deleted` (`TenantPurgeModule`) through the inbox.
- **Health:** `/health` checks the database, RabbitMQ, Pistis and Polis (only the database is required).

## Tests

`test/global-setup.ts` starts Postgres and RabbitMQ, applies the migrations and fails if the entities differ from them; `test/app.ts` replaces `PolisClient` with `test/fake-polis.ts`. `test/meetings.e2e-spec.ts` covers creating with participants and a call, idempotency, the content checks, the organization's meetings and project-limited tokens, the list's order, filters and cursors, permissions and other organizations, the lifecycle and channels, `If-Match`, participants' rules and events, retention and the settings, archived projects, the stream (resuming with `Last-Event-ID`) and a project's purge.
