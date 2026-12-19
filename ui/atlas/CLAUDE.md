# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Atlas

Atlas is Aether-os's management interface (see `../../CLAUDE.md`): where an organization's owners and admins manage it: its departments, teams and people, and who has access with which role (Polis). It is, in `ui/` beside Iris (`../iris`) and the design system both are built with (`../harmonia`, `@aether-os/harmonia`): a Next.js 16 app (App Router, React 19, TypeScript, Tailwind CSS v4, ESLint, Cache Components on) in the pnpm workspace (run `pnpm install` from `../../`). Read `AGENTS.md` first: this Next.js differs from older versions (e.g. `proxy.ts` replaces middleware), and its guides are in `node_modules/next/dist/docs/`.

The theme: `app/layout.tsx` puts `themeScript(THEME_KEY)` in `<head>`, `ThemeSwitch` in the header, remembered under `atlas-theme` (`lib/theme.ts`); `app/globals.css` imports `@aether-os/harmonia/theme.css` after Tailwind. `GET /health/live` answers while it runs; `GET /health` reports whether Pistis (required: `503` without it) and Polis answer (`lib/health.ts`), and is its readiness when deployed (`faber.yaml`, `../../faber/CLAUDE.md`).

```bash
pnpm dev            # dev server (Turbopack) on :3012 (the root's `pnpm start:dev` too, or ATLAS_PORT)
pnpm build
pnpm start          # production server on :3012
pnpm lint
pnpm test           # vitest: lib/**/*.test.ts
pnpm generate:api   # lib/api/generated/polis-api.ts from @aether-os/contracts (Polis's spec)
```

**Turbopack's dev cache on disk is off** (`turbopackFileSystemCacheForDev: false` in `next.config.ts`, Iris's too): started on a cache from before files changed, Next 16.4.6 refreshes the page without end. Try it again after upgrading Next.

Locally Atlas needs Pistis (`localhost:3003`: sign-in, and members' names and email addresses, `GET …/users`, and service accounts' names) and Polis (`3001`). Configuration is read on the server when used (`lib/config.ts`): `PISTIS_ISSUER`, `ATLAS_CLIENT_ID` (`atlas`), `ATLAS_URL`, `ATLAS_SESSION_SECRET` (≥ 32 characters), `POLIS_URL`, `PISTIS_URL` (defaults to the issuer's origin); outside production each has a local default, `next start` (production) needs them all (`.env.example`; locally `pnpm env:sync` writes `.env` from the root `.env`, checked against `config/env.schema.json`, kept in step with `lib/config.ts` by hand). Pistis registers the public client `atlas` (redirect `http://localhost:3012/auth/callback`) outside production. To sign in locally, create a user with Pistis's `operator` client (`../../pistis/CLAUDE.md`, "Creating a user locally") and an organization they own (in Iris).

## Signing in, and who gets in (`lib/auth/current.ts`, `app/auth`, `proxy.ts`)

Atlas is Pistis's OAuth client on the server ("backend for frontend"), through `@aether-os/sign-in` (`../sign-in/CLAUDE.md`), shared with Iris: `lib/auth/current.ts` sets it up with its own client (`atlas`) and cookies (`atlas_session`, `atlas_sign_in`); the browser never holds a token. The routes under `app/auth/` each call the package's, and `proxy.ts` its `proxy` (no `unavailablePath`: with Pistis down and the token expired, the session ends). `GET /auth/sign-in[?organization=<id>][&returnTo=/path]` starts an authorization code flow with PKCE for the platform resource or an organization's; `GET /auth/callback` finishes it; `POST /auth/sign-out` signs out of Atlas and Pistis; `GET /auth/expired?token=<fingerprint>` drops a session whose token a service refused (`401`, from `call()` in `lib/api/http.ts`). `proxy.ts` refreshes the access token a minute before it expires; a refused refresh ends the session. Unlike Iris there's no refresh after a `403`: Atlas only lets in people whose token already says they may manage.

- **Owners and admins only.** `/orgs` lists only the organizations where the person is an `owner` or `admin` (their memberships, from Polis); choosing one is a sign-in for a token scoped to it. Every page and Server Function of an organization calls `requireAdmin(organizationId, returnTo)` (`lib/auth/current.ts`): no session goes to sign in, a token for another organization signs in for this one, and a token without `owner` or `admin` in its `org_roles` (`isAdmin`, `lib/admin.ts`) goes back to `/orgs?error=not-admin`. A layout doesn't guard its pages (they render in parallel), so the check is in each. Polis checks every call itself (`org:manage` for departments and teams, `member:manage` for people): the roles in Atlas decide who gets in, not what's allowed.

## Pages (`app/orgs/[organizationId]`)

- **Overview:** how many active departments and teams, how many people (and how many signed up).
- **Departments:** the list (people and teams in each), a new one (name, slug, description); a department's page changes its name and description, archives it (Polis refuses while active projects are in it, `DEPARTMENT_HAS_PROJECTS`), and lists its people, teams and projects (read only: projects are Iris's).
- **Teams:** the list (their departments), a new one (name, slug, description, departments); a team's page changes them, archives it (it keeps its members, takes no changes), adds and removes members (the organization's people).
- **Members** (`/members`): who has access (Polis's user memberships, named from Pistis's `GET …/users` or the person linked to them, linked to that person's page) with their role: change it, remove access (Polis removes their project roles too); and **Give access** to a person who has signed up (linked to a user) and has none yet. Atlas shows and sets one role per member, the highest (`highestRole`). Not your own (you'd lock yourself out), an owner's only as an owner, and only owners are offered `owner` (`assignableRoles`): Polis refuses the rest anyway (and the last owner, `LAST_OWNER`). Its **service accounts** (`service-accounts.tsx`: Pistis's, with their Polis membership; what tasks and automations run as) are managed here too, Iris only lists them: create one with a role (member or viewer; two calls, so an account left without a role is shown with a form to give it one), change or remove its role, disable and enable it. Their API keys have no page yet.
- **Projects** (`/projects`): every project; a project's page lists who has a role in it (people and service accounts) to change or remove, and gives a member or a service account a role (`withoutProjectRole`: members without one, not owners or admins, who are admins of every project; `accountsWithoutProjectRole`: active ones in the organization; Polis caps the role by the organization role, `PROJECT_ROLE_EXCEEDS_CAP`). An archived project's roles are read only. Creating and changing projects stays in Iris.
- **People:** the list (role or email, departments, access: a member's role, signed up without access, invited (a pending invitation, with its role), or not signed up, with a last invitation that expired or was revoked), someone new (name, email, role, gender, description, departments, and optionally an invitation: role and 1 to 90 days, `PersonRequest.invitation`); a person's page changes them, deletes them (out of every department and team), lists their teams, and shows their **Access**: their role to change or remove, access to give once they've signed up, their pending invitation (by whom, until when) to revoke, or Invite (someone who hasn't signed up) and Invite again (after one expired or was revoked). A person is linked by Polis to the user with the same email address.
- **Invitations** (`/invitations`, `../../docs/invitations.md`): the organization's invitations by status (`?status=`, pending by default), newest first, a page at a time (`?cursor=`): the person, role, inviter, and what came of it (`outcomeOf`); a pending one is revoked with `If-Match` its version (`VERSION_MISMATCH` when it changed). `lib/invitations.ts` (tested) holds the labels, the form's checks (`invitationFrom`) and what a person's Access panel offers (`invitationOffer`). Not built: the organization's `requireVerifiedEmail` setting.

## Onboarding (`app/onboarding`)

`/onboarding` (from `/orgs`, "Set up a new organization") sets up a new organization with **Initium** (`../../initium/CLAUDE.md`, `lib/api/initium.ts`, `INITIUM_URL`): organization, structure (departments and teams), project, model key, colleagues, then a review that completes it. Anyone signed in may; it isn't behind `requireAdmin`, since the organization doesn't exist yet.

- **Initium's state decides what's shown** (`lib/onboarding.ts`, tested): each step is saved when it's sent, so closing the page and coming back goes on at the next step; `?step=` opens the current step or one that's done or skipped (read only). The onboarding starts with the first step sent, not by looking.
- **Every step after the organization needs a token for it:** creating it goes through `/auth/sign-in?organization=…&returnTo=/onboarding`, and so does the page when the session is for another one.
- **Half-done steps** (Polis refused a slug part of the way) keep what was made already, locked, and can't be skipped; the rest can be corrected.
- The model key goes through a Server Function to Initium and on to Pylon; it's never in a state that's returned.

**Knowledge** (`/knowledge`, `../../episteme/CLAUDE.md`, `lib/api/episteme.ts`, `EPISTEME_URL`): the organization's governed knowledge (Episteme: policies, procedures, runbooks, …), not Seshat's project knowledge, which is Iris's.

- The overview: totals and every resource, searched and filtered in the browser. `/knowledge/new`: what it is, whom it belongs to (the organization, a department or a project; it can't change later), who answers for it, optionally who approves, and its first draft (typed, or read from a Markdown file in the browser).
- A resource's page: **what's next** for the version being worked on (the open one, or an approved one not published yet) on top: submit, approve / ask for changes / reject, take back, publish; then its sections (`SectionNav`): the content (`?version=`, else the published; `&against=` compares it with another, Episteme's diff) with whether Seshat indexed it and its reviews, the versions (with Restore), who answers for it (stewards), where it applies (scopes), the history (Episteme's audit, newest first) and settings (details; delete while never published, else archive).
- `/knowledge/[resourceId]/edit`: the open draft, or a new version from the published one (made when it's saved).
- **Reviews & approvals** (`/reviews`): versions in review and approved ones waiting to be published. A resource doesn't name its approved version, so the versions of those that may have one are read (`mayHaveApproved`).
- Who may do what is Episteme's to decide; `mayDo` only hides what it would refuse: editing is the author's, owners' and maintainers', approving the approvers' (anyone here without any). An approver has to be a person linked to a user: someone invited who hasn't signed up can't approve.
- The content is untrusted: shown with `@aether-os/harmonia/markdown` (no HTML, no remote images). `lib/knowledge.ts` (tested) holds the labels, filters, form checks, sentences and diff lines. Not built: taxonomy (Episteme has none yet), attachments, review schedules.

**Integrations** (`/integrations`, `../../docs/git.md`, Connecting a repository): GitHub, through Proxenos (`lib/api/proxenos.ts`, `PROXENOS_URL`). **Connect GitHub** (`POST …/github/connect` with `returnTo` this page, then a redirect to the GitHub App's installation page; GitHub and Proxenos, with its `ATLAS_URL`, send the person back with `?github=connected` or `?github=failed&reason=…`, shown as a message: `lib/github.ts`, tested), the installations (**Sync with GitHub**) and the repositories they cover. Linking a repository to a project stays in Iris, on the project's page. With Proxenos down the page says so.

**The agent wizard's runtime** (`lib/agent-draft.ts`): steps per task, and for a sandbox its image (one Hephaestus allows, `SANDBOX_IMAGES`; a wrong one is refused with the list), memory, workspace and network. A new version keeps what the one before had, its policy pin too.

**An agent's Organization tab** (`agents/[agentId]/organization.tsx`): its department, teams and responsibilities (each with a person answering for it), Polis's agent placement (`…/agent-placements/{agentId}`). The department and teams are saved as they're chosen, the responsibilities with a button; each change sends the version the page showed (`If-Match`). Read only for an archived agent.

`lib/members.ts` (tested) joins memberships, Pistis's users and persons; `lib/access.ts` loads them for a page. A role `<select>` is keyed on the current role, since a form resets after its action and would otherwise show the old one.

Forms are client components (`useActionState`) over Server Functions (`actions.ts` beside each page), bound to the organization's and the resource's IDs. A refused form shows Polis's message (`messageOf`, `lib/api/messages.ts`, by problem code) and keeps what was typed (`FormState.values`, `lib/forms.ts`); department checkboxes show the active departments and archived ones only while checked (Polis keeps someone in an archived department but takes no one new). Lists are read whole, page by page (`all`, `lib/api/http.ts`). A Polis that doesn't answer is an error page with "Try again" (`app/error.tsx`).

Take the look from `@aether-os/harmonia` (the sidebar, page headers, tables, cards, form styles, icons, the theme), never by copying Iris's components; what both apps need and knows nothing about a service's data goes into `../harmonia`. Its built package is what Atlas imports: after changing it, `pnpm build` there (or `pnpm dev`).
