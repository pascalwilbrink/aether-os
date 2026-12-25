<h1 align="center">Archeion</h1>

<p align="center"><em>After the <em>archeion</em>, the city's record office, where its documents were kept and copied from: the templates and starter kits of Aether-os.</em></p>

Archeion keeps each organization's catalog of **templates** and **starter kits** for [Aether-os](../CLAUDE.md). A template is one resource (a project, a team, an agent) written as its owner's own create request, or a set of files rendered with Handlebars: a Laravel feature's controller, service and repository, or a Slidev presentation with a theme. A starter kit puts templates and other kits together, so a new project can start from a kit instead of an agent writing the scaffolding.

## What it does

- **Versions like agents':** each template and kit has semantic versions, drafted, published (never changed again) and deprecated. Several published versions live side by side; a kit's dependencies name version ranges.
- **Packages checked before anything is kept:** a version is a package (an `archeion.yaml` manifest, a JSON Schema for its parameters, its templates, partials and assets). Every problem is reported at once, and `POST …/validations` checks one without keeping it.
- **Kept in Loculus:** each version's package is one zip, an organization file in [Loculus](../loculus/CLAUDE.md), downloaded through signed URLs.
- **Starter kits that resolve:** publishing a kit needs every dependency to have a published version in its range, and no kit may come back to itself.
- **Events for everything:** every change goes out on `archeion.events`, so [Mnemon](../mnemon/README.md) records it.

Rendering, composition, scaffolds on tasks and provisioning plans that [Initium](../initium/CLAUDE.md) applies are designed but not built yet. The design is in [`docs/archeion.md`](../docs/archeion.md); the service's layout is in [`CLAUDE.md`](CLAUDE.md).
