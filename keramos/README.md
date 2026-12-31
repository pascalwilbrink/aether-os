<p align="center">
  <img src="assets/logo.webp" width="240" alt="Keramos: a Greek amphora with a terminal prompt on its side" />
</p>

<h1 align="center">Keramos</h1>

<p align="center"><em>Clay, shaped into useful things: the command line of Aether-os.</em></p>

Keramos is one `keramos` command for the people who use [Aether-os](../CLAUDE.md). Developers use it to build agents and integrations, organization owners and admins to manage their organization, and operators to see how the services are doing. It's a client, never a service: it calls the services' public APIs with the signed-in person's token, as Iris does, and every rule stays in the service that owns it.

> **Status: the foundation, signing in, organizations, the local workspace, projects, the services' health, agents and knowledge are built** (configuration, profiles, context, output; `account login`, `logout`, `whoami`, `status`; `organization list`, `show`, `use`, `create`; `workspace init`; `project list`, `show`, `use`, `create`, `archive`; `services list`, `status`; `agent list`, `show`, `create`, `publish`, `deprecate`, `archive`, `run`; `knowledge search`, `ingest`). Every command of the design is declared, and those not built yet say what they wait for. [`CLAUDE.md`](CLAUDE.md) has the details, the open questions and the roadmap.

## Trying it

```bash
pnpm --filter @aether-os/keramos build
node keramos/dist/cli.js --help
node keramos/dist/cli.js profile create production --domain aether.example.com --use
node keramos/dist/cli.js config list           # every setting, and where it comes from
node keramos/dist/cli.js account login
node keramos/dist/cli.js organization list
node keramos/dist/cli.js organization use acme  # signs in to it, then every command acts there
```

## What it does

Commands take the form `keramos <resource> <action>`, and every one has `--help` and runs without prompts when its flags are given.

```bash
keramos account login                   # sign in through Pistis, in the browser
keramos organization use acme           # choose the organization (and its token)
keramos project use platform-team       # choose the project (a Polis project)
keramos workspace init                  # a local workspace: keramos.yaml in this directory
keramos agent create --file agent.yaml  # agents and their versions, in Agora
keramos agent publish my-agent
keramos agent run my-agent "Sort the new issues" --as ci-bot   # a Hephaestus task as a service account, followed until it ends
keramos knowledge search "release process"
keramos knowledge ingest docs/runbook.pdf
keramos services status                 # every service's health
```

- **Signing in:** through Pistis in the browser (the authorization code flow with PKCE, on a loopback address; `--no-browser` prints the address), with refresh tokens kept in the operating system's credential store and never in plain files. Where there's no credential store, and in CI, a service account's API key (`KERAMOS_API_KEY`), exchanged at every run and never stored.
- **Context:** each command acts as someone, in an organization and, where it matters, in a project. These come from a flag, then an environment variable, then the nearest `keramos.yaml`, then the global configuration. Keramos never guesses.
- **Configuration:** global, per user (profiles for local, staging and production, each with its platform's domain: every service at `https://<host>.<domain>`), kept apart from a local workspace's committed `keramos.yaml`.
- **Output:** text by default, JSON on request, with exit codes scripts can rely on.

Later resources follow the same pattern as their services are ready: tasks, workflows, automations, work, policies, files, keys and budgets.

## Still open

A few questions are still open: how people sign up, what `knowledge sync` means, and signing in to several organizations at once. For those, use Iris and Atlas, or the services' APIs ([`contracts/`](../contracts)).
