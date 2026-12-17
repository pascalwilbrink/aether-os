<p align="center">
  <img src="assets/logo.webp" width="240" alt="Faber: a compass and a chisel crossed over a blueprint scroll, framed by laurel and circuit lines" />
</p>

<h1 align="center">Faber</h1>

<p align="center"><em>Latin for "maker, craftsman": the deployment generator of Aether-os.</em></p>

Faber is a command-line tool that writes the deployments of [Aether-os](../CLAUDE.md). For each service it writes a Pulumi TypeScript program that deploys the service: its container, database, message-bus access, secrets, configuration, routes and migrations. It also writes one program for the platform the services share. Faber writes code, and people (or their own pipeline) run Pulumi on it. Faber holds no cloud credentials and keeps no state.

## What it does

- **A descriptor per service:** each service has a `faber.yaml` beside its `package.json`. It holds what Faber can't infer from the repository and what a person decided: resources, replicas, the services it calls, its route and its secrets' paths. `faber init` writes a first one.
- **Thin programs, logic in components:** a generated program calls Faber's Pulumi components (`AetherService`, `ServiceDatabase` and the rest). How a service is deployed is decided once, in the components, and tested there under Pulumi's mocks.
- **Pluggable targets, chosen when generating:**
  - `docker`: plain Docker on one host.
  - `kubernetes`: plain Pulumi resources, with Postgres and RabbitMQ in the cluster through operators, installed only when asked.

  Both share one OPA for the platform.
- **Images:** `faber image` writes every NestJS service's `Dockerfile` from one template, so the images stay alike.
- **Secrets as paths:** no secret value appears anywhere Faber writes. Services load their own secrets from OpenBao when they start. Pistis's clients are written centrally from every descriptor. `deploy/platform/BOOTSTRAP.md` lists the steps a person follows to set up OpenBao.
- **Checked in CI:** `deploy/` is committed. `faber check` fails on an invalid descriptor, on a Dockerfile edited by hand, and on a generated file that's out of date.

Nothing has been deployed with it yet; neither target has run `pulumi up`. The design, the descriptor's fields and the open questions are in [`CLAUDE.md`](CLAUDE.md). The generated programs are in [`deploy/`](../deploy).

## Using it

```bash
pnpm install                              # at the workspace root
pnpm build                                # at the root: faber check reads the services' builds
pnpm --filter @aether-os/faber build      # then, from anywhere in the repository:

node faber/dist/cli.js list [--order]     # the described services (--order: the order to deploy them in)
node faber/dist/cli.js check [service…]   # validate descriptors, Dockerfiles and deploy/
node faber/dist/cli.js init <service>     # a first faber.yaml (--host <host> or --internal)
node faber/dist/cli.js image [service…]   # write the services' Dockerfiles
node faber/dist/cli.js generate [service…] [--all] [--target docker|kubernetes]
node faber/dist/cli.js diff [service…] [--all] [--target docker|kubernetes]   # what generate would change
```

```bash
pnpm --filter @aether-os/faber test       # the commands on a fake workspace, the components under Pulumi's mocks
pnpm --filter @aether-os/deploy build     # type-check the generated programs against the components
```
