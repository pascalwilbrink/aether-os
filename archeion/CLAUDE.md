# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Archeion

Archeion is Aether-os's catalog of an organization's **templates and starter kits**, and the engine that turns them, with parameters, into **provisioning plans**: the resources to create in the services that own them, in order, and the files to write. It never creates those resources itself: Initium applies plans with the person's own token. The *archeion* was a Greek city's record office.

Package: **`@aether-os/archeion`**, port **`3020`**, database `archeion`, exchange `archeion.events`.

Status: **designed, nothing built.** The design is `../docs/archeion.md`; read it, the root `../CLAUDE.md`, `../docs/api.md` and `../docs/engineering.md` before writing code here.

## Decisions (summary; the reasons are in `../docs/archeion.md`)

- **Two concepts:** templates (one resource, rendered as the owning service's own create request, or a set of files) and starter kits (templates and kits composed, parameters passed down by `inherit` and `with`). No blueprints yet.
- **The organization's catalog** only: everything under `/v1/organizations/{organizationId}`, by UUID; semver is a field.
- **Plans, not provisioning:** Archeion composes, renders and checks; **Initium** applies a plan's resources, step by step, with the person's token, and **Hephaestus** writes files: a task's **scaffold** (a pinned file template version and parameters) is rendered, unpacked into its sandbox and committed before the agent runs. Archeion never calls Agora, Polis, Kairos or the others to create anything.
- **What it's for:** a new project from a starter kit (resources and base code), a task that starts from scaffolded files (a Laravel feature's controller, service and repository), a deliverable from a kit (a Slidev presentation with the kit's theme).
- **Resources checked against their owners' contracts:** each resource template's rendered request is checked with the owner's Zod schema from `@aether-os/contracts`.
- **Handlebars, locked down:** `strict`, `knownHelpersOnly`, Archeion's own helpers only, the package's partials only, no prototype access, rendering in a worker thread with time and memory limits; packages are untrusted input.
- **Deterministic:** the same packages, parameters and resolution give the same plan (`inputsSha256`).
- **Storage:** manifests and metadata in Postgres; package contents as one zip per version in Loculus (organization files, Archeion's own token with `files:manage`); a plan's files in its project, written with the caller's token.
- **Layout:** controller → service → TypeORM repository with mappers, like every service; libraries `catalog`, `packages`, `rendering`, `composition`, `plans`.
- **Permissions:** `org:template:read`, `org:template:write`, `org:template:publish` (Krepis's table).

## Build order

1. Contract and catalog (templates, starter kits, versions, packages in Loculus, events).
2. Rendering and composition, the examples (`examples/`) and the seed.
3. Scaffolds on tasks in Hephaestus and Iris, with the end-to-end check.
4. Provisioning plans, Initium applying them, Atlas's **New project from a kit**.
5. More resource types; Initium's onboarding offering starter kits; repositories created by Proxenos.

## Open questions

See `../docs/archeion.md`, Open questions: a shared catalog, unattended plans from Kairos, updating what a plan made, pushing files to a new repository, blueprints.
