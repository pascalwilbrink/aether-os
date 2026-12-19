<p align="center">
  <img src="assets/logo.webp" width="240" alt="Iris: a winged sandal beneath a rainbow of circuit lines" />
</p>

<h1 align="center">Iris</h1>

<p align="center"><em>The messenger between gods and mortals: the web app for working with Aether-os.</em></p>

Iris is where people work with [Aether-os](../../CLAUDE.md): their agents, projects, tasks, work, knowledge and automations, in one place. It's a Next.js app that signs people in through Pistis on its own server and calls every service's public API with the person's token. Organizations themselves (departments, teams, people and who has access) are managed in [Atlas](../atlas/README.md).

## What it does

- **Agents and councils:** write agents and their versions, choose their tools and skills, publish and archive them; councils of agents.
- **Projects and tasks:**
  - create tasks, from scratch or from templates, and follow them live (the runner's steps, model calls and tool calls);
  - cancel and retry tasks, review their artifacts, and download file artifacts;
  - tasks that work in a linked GitHub repository.
- **Work:** each project's work items, and the organization's work outside any project (Ergon). That covers their status, who's assigned, their parts and dependencies, comments, artifacts, handoffs, queues and templates, and the tasks agents ran for them.
- **Knowledge:** each project's knowledge in Seshat: search it, write it, upload documents, and review what agents propose.
- **Sessions and the copilot:** talk to an agent or a council live, over AG-UI with CopilotKit. A copilot on every project page knows the page you're on, and can open pages and draft knowledge and tasks you save with a click.
- **Automations:** automations in Kairos and their runs, including those that start an agent on work assigned to it.
- **Settings:**
  - members, service accounts and access to projects;
  - connecting GitHub;
  - model provider keys and budgets;
  - tool servers (MCP) and skills.
- **The inbox:** Kerykes's notifications, with the unread count in the sidebar.

Iris has a sidebar and light and dark themes from the design system ([`@aether-os/harmonia`](../harmonia)). Its sign-in is shared with Atlas ([`@aether-os/sign-in`](../sign-in)). When a service isn't running, its pages say so and the rest of Iris keeps working. Every page, and how it's built, is listed in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
pnpm start:dev        # here: the dev server on port 3010, as the root's `pnpm start:dev` runs it (IRIS_PORT)
pnpm dev              # or Next.js's default, on port 3000
```

Iris needs Pistis, Polis, Hephaestus, Agora and Pylon running. Proxenos (GitHub), Kairos (automations), Kerykes (the inbox), Seshat (knowledge) and Ergon (work) are optional. To sign in locally, create a user with Pistis's `operator` client (see [Pistis's `CLAUDE.md`](../../pistis/CLAUDE.md)).

```bash
pnpm test             # vitest: lib/**/*.test.ts
pnpm lint
pnpm build            # also checks prerendering
pnpm start            # the production server
pnpm generate:api     # API types from every service's spec in @aether-os/contracts
```

Its image is built from the repository root: `docker build -f ui/iris/Dockerfile -t aether-os/iris .`. Configuration is read when a request needs it, so one image serves every environment.
