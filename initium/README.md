<p align="center">
  <img src="assets/logo.webp" width="240" alt="Initium: a seedling breaking through the stone floor of an open temple doorway, flanked by laurel and circuit lines" />
</p>

<h1 align="center">Initium</h1>

<p align="center"><em>Latin for "a beginning": onboarding in Aether-os.</em></p>

Initium is where a person who has just signed in to [Aether-os](../CLAUDE.md) creates an organization from scratch and sets it up, one step at a time. Nearly everything it does is a call to Polis. Each call is made with the person's own token, so the service that owns each change decides whether to allow it.

## What it does

- **Steps:** `organization` comes first and is required; the person becomes its owner. After that, in any order and each skippable:
  - `structure`: departments and teams;
  - `project`: the first project;
  - `modelKey`: a key for a model provider, passed on to Pylon;
  - `invitations`: colleagues.
- **The person's authority, never its own:** Polis and Pylon check every change themselves. Initium has no client in Pistis and no platform permission. Every step after the organization needs a token for the new organization.
- **Resumable:** each step records the IDs Polis returns as they come back. A step that fails half way resumes with the same request, and anything already created by the same person is reused rather than created twice.
- **Colleagues:** each colleague becomes a Polis person. Those who have already signed up get a membership with the chosen role at once. The rest wait until they sign up, and then an owner or admin gives them access in [Atlas](../ui/atlas/README.md). No one is emailed yet.
- **No secrets kept:** the model key goes straight to Pylon (OpenBao). Initium never stores, logs or returns it, and never puts it in an event.
- **One at a time:** a person has at most one onboarding in progress, and starting again returns it. Completed and abandoned onboardings are kept. Every change is published as an event (`onboarding.started`, `.step-finished`, `.completed`, `.abandoned`).

Initium has an API only. Onboarding screens in Iris come later, Colleagues are invited through Polis's invitations, granted when they sign up with a verified address ([`docs/invitations.md`](../docs/invitations.md)). How it's built, and the open questions, are in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
docker compose up -d  # at the root: Postgres, RabbitMQ and the rest
pnpm start:dev        # here: build, migrate, watch on port 3015
```

It needs Pistis to sign people in, Polis for every step, and Pylon for the model key.

```bash
pnpm test             # unit tests: the steps and the service against fake Polis and Pylon
pnpm test:e2e         # against Postgres and RabbitMQ in containers (needs Docker)
pnpm generate:api     # types and Zod from ../contracts/initium.*.yaml and the clients it uses
```

The HTTP API is [`contracts/initium.openapi.yaml`](../contracts/initium.openapi.yaml), its events [`contracts/initium.asyncapi.yaml`](../contracts/initium.asyncapi.yaml).
