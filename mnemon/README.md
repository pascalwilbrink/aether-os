<h1 align="center">Mnemon</h1>

<p align="center"><em>After the <em>mnēmōn</em>, who kept the record of a Greek city's transactions: the audit log of Aether-os.</em></p>

Mnemon keeps every organization's audit log for [Aether-os](../CLAUDE.md). Every service already publishes each change it makes as an event, so Mnemon listens to every service's events and keeps each one as an entry. An entry says who made the change and on whose behalf, which service, what changed, in which project, and when. Owners and admins read the log in [Atlas](../ui/atlas/README.md).

## What it does

- **Every event of every service but Pistis:** it subscribes to each exchange with `#`, so new event types are recorded without anyone keeping a list. Pistis's user events carry personal data and go to Polis alone.
- **Only an organization's events, once each:** an event without an organization isn't recorded, and an entry's ID is its event's ID.
- **Append-only, with a retention:** entries are kept 400 days, then deleted.
- **Read only:** `GET /v1/organizations/{organizationId}/audit-entries`, with filters for project, service, event type, actor, resource and time. Reading needs `org:audit:read` (owners and admins).

The design is in [`docs/audit.md`](../docs/audit.md); the service's layout is in [`CLAUDE.md`](CLAUDE.md).
