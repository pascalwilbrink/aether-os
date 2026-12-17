<p align="center">
  <img src="assets/logo.webp" width="240" alt="Keramos: a Greek amphora with a terminal prompt on its side" />
</p>

<h1 align="center">Keramos</h1>

<p align="center"><em>Clay, shaped into useful things: the command line of Aether-os.</em></p>

Keramos is one `keramos` command for the people who use [Aether-os](../CLAUDE.md). Developers use it to build agents and integrations, organization owners and admins to manage their organization, and operators to see how the services are doing. It's a client, never a service: it calls the services' public APIs with the signed-in person's token, as Iris does, and every rule stays in the service that owns it.

> **Status: designed, nothing built yet.** This README describes the design in [`CLAUDE.md`](CLAUDE.md), which has the details, the open questions and the roadmap.

## What it will do

Commands take the form `keramos <resource> <action>`, and every one has `--help` and runs without prompts when its flags are given.

```bash
keramos account login                   # sign in through Pistis, in the browser
keramos organization use acme           # choose the organization (and its token)
keramos workspace init                  # a local workspace: keramos.yaml in this directory
keramos agent create --file agent.yaml  # agents and their versions, in Agora
keramos agent publish my-agent
keramos agent run my-agent              # a Hephaestus task, followed until it ends
keramos knowledge search "release process"
keramos knowledge ingest docs/runbook.pdf
keramos services status                 # every service's health
```

- **Signing in:** through Pistis in the browser (the authorization code flow with PKCE, on a loopback address), with tokens kept in the operating system's credential store and never in plain files. In CI, a service account's API key (`KERAMOS_API_KEY`).
- **Context:** each command acts as someone, in an organization and, where it matters, in a project. These come from a flag, then an environment variable, then the nearest `keramos.yaml`, then the global configuration. Keramos never guesses.
- **Configuration:** global, per user (the platform's URL, profiles for local, staging and production), kept apart from a local workspace's committed `keramos.yaml`.
- **Output:** text by default, JSON on request, with exit codes scripts can rely on.

Later resources follow the same pattern as their services are ready: projects, tasks, automations, work, policies, files, keys and budgets.

## Before it's built

A few questions are still open: what a "remote workspace" is in Polis's terms, how people sign up, what `knowledge sync` means, and how the services are reached from outside the cluster. Until those are settled, use Iris and Atlas, or the services' APIs ([`contracts/`](../contracts)).
