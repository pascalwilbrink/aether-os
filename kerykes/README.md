<p align="center">
  <img src="assets/logo.webp" width="240" alt="Kerykes: a herald's horn hung with ribbons, sending out sound waves between laurel branches" />
</p>

<h1 align="center">Kerykes</h1>

<p align="center"><em>The heralds of ancient Greece: notifications in Aether-os.</em></p>

Kerykes tells people when something in [Aether-os](../CLAUDE.md) needs them. It listens to other services' events, decides who should be told, keeps each person's inbox for each organization, and sends email.

## What it does

- **What it tells people:**
  - from Hephaestus: drafts waiting for review, failed and finished tasks, paused tasks, and a council's plan waiting for its session's person;
  - from Pylon: budgets nearly used;
  - from Polis: new memberships;
  - from Ergon: work assigned to a person, and work waiting for review;
  - from Kairos: workflows waiting for an approval.
- **Who is told:** the person concerned, a project's approvers, or the organization's owners and admins. Recipients are looked up from Kerykes's own copy of Polis's memberships, and only people who still hold the right permission are told. Repeats are grouped, so one failure, review round or budget window gives one notification.
- **Its own words only:** messages are written from Aether-os's own data. They never quote a task's title, an issue or an agent's output; the project's name is the most they include.
- **The inbox:** each user's notifications, newest first, which they can mark read or unread, one at a time or all at once. The API serves the inbox, and Iris shows it.
- **Email:** sent over SMTP with retries and backoff. Before each email, Kerykes checks again that the person may still see what it's about, and every email links back to Iris.

Preferences, digests, watchers, Slack and Teams through Proxenos, and other email providers come later. The design is in [`docs/notifications.md`](../docs/notifications.md). How it's built is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ, Mailpit and the rest
pnpm start:dev        # here: build, migrate, watch on port 3006
```

Email is off by default: deliveries are recorded as skipped. With `EMAIL_DRIVER=smtp` and `SMTP_URL=smtp://localhost:1025`, emails go to Mailpit, where you can read them at `localhost:8025`. Kerykes asks Polis, Ergon and Pistis who to tell, so they need to be running.

```bash
pnpm test             # unit tests: the rules for who is told, configuration
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/kerykes.openapi.yaml, the clients and events it uses
```

The HTTP API is [`contracts/kerykes.openapi.yaml`](../contracts/kerykes.openapi.yaml). Kerykes publishes no events yet.
