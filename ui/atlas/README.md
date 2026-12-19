<p align="center">
  <img src="assets/logo.webp" width="240" alt="Atlas: a kneeling titan holding up a glowing globe of stars and gears" />
</p>

<h1 align="center">Atlas</h1>

<p align="center"><em>The titan who holds up the heavens: the management interface of Aether-os.</em></p>

Atlas is where an organization's owners and admins manage it in [Aether-os](../../CLAUDE.md): its departments, teams and people, and who has access with which role. It's a Next.js app beside Iris, built on the same design system ([`@aether-os/harmonia`](../harmonia)) and signing in through Pistis the same way ([`@aether-os/sign-in`](../sign-in)). Iris is where the work is done; Atlas is where the organization is kept in order.

## What it does

- **Owners and admins only:** after signing in, a person sees only the organizations where they're an owner or an admin. The browser never holds a token.
- **Overview:** how many departments, teams and people the organization has, and how many people have signed up.
- **Departments:** create, rename, describe and archive them, with their people, teams and projects.
- **Teams:** create and change them, their departments and their members.
- **People:** the organization's people (Polis's persons), their departments and teams. A person is linked to the user who signs up with the same email address.
- **Members:** who has access and with which role. Change a role, remove access, or give access to someone who has signed up. Nobody can lock themselves out, and only owners can make owners.
- **Projects:** who has a role in each project, people and service accounts alike. Projects themselves are created and changed in Iris.

Everything is read from and written to Polis, with names from Pistis. How it's built is in [`CLAUDE.md`](CLAUDE.md).

## Running it

```bash
pnpm install          # at the workspace root
pnpm env:sync         # at the root, after `cp .env.example .env` there
pnpm dev              # here: the dev server on port 3012 (or the root's `pnpm start:dev`)
```

Atlas needs Pistis (`localhost:3003`) and Polis (`localhost:3001`) running.

```bash
pnpm test             # vitest: lib/**/*.test.ts
pnpm lint
pnpm build            # then `pnpm start` for the production server on 3012
pnpm generate:api     # Polis's types from @aether-os/contracts
```
