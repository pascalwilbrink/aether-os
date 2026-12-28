# Skills and skill evolution

How agents get better at the work itself: reusable skills that agent versions pin, created by people first, and later extracted from successful work, evaluated and published. See `learning.md` for how skills differ from project knowledge.

Status: phase 3 of `learning.md` (registry and manual creation) is **built, in Agora** (moved from Hephaestus, below); phase 4 (evolution) is designed in `skill-evolution.md`. Not built: quality per skill version, extraction, evaluation, candidates and publishing.

## Decisions

| Decision | Choice |
|---|---|
| Format | **Agent Skills** folders: `SKILL.md` (front matter with `name` and a one-line `description`) and its files, as Mastra reads them. |
| Scope | **Organization**: a skill is reusable across the organization's projects. Proposal: project skills later, if a need appears. |
| Owner | **Agora**, with the agents (skills are part of what an agent is). Hephaestus keeps a copy of skills and their versions, from Agora's events, for runs. |
| Versions | **Immutable and pinned**: an agent version pins a skill version; a new skill version changes nothing until a new agent version pins it. |
| What a skill may hold | **Procedure, not project facts** (`learning.md`). No credentials, no organization data beyond what the procedure needs. |
| Evolution | **Agents propose, Kriterion evaluates, people publish.** No skill version reaches an agent version without a person approving it. |

## Phase 3: the registry (built, in Agora)

- `/v1/organizations/{id}/skills`: list and read (`agent:read`), create with the first version (`agent:write`), archive (no new versions; new agent versions can't choose it; versions already pinned keep running), and `…/versions` (create the next one, list, read one with its files).
- A version is the whole folder (at most 100 files, 1 MiB) and never changes; it's checked when created (`SKILL.md` at the root with the skill's `name` and a `description`, no `.` or `..` path segments).
- Agent versions pin `{ name, version, enabled }`; creating one checks each enabled skill is active and has that version.
- At run time the pinned versions are in the agent's Mastra workspace (`skill`, `skill_read`, `skill_search` tools; the prompt lists each skill's name and description and says to read one before doing what it's for), and with a sandbox their files are copied to `/workspace/skills/<name>` so their scripts can run.
- Iris: a Skills page (write and version skills) and choosing an agent version's skills.

**Moving to Agora** (after agents), in two steps:

1. **Built:** Agora has the same API (`../contracts/agora.openapi.yaml`, `agora/libs/skills`) and publishes every change (`skill.created`, `skill-version.published` with the version's files, `skill.archived`; the skill is the aggregate, its `revision` the `aggregateVersion`); `pnpm import:hephaestus` in `agora/` brings Hephaestus's skills and versions over with their IDs, at `revision` 1, publishing nothing.
2. **Built:** Hephaestus keeps a copy of skills and versions from those events (its tables, at `revision` 1 for the rows from before) and has dropped its skills API; Agora checks a version's skills itself instead of asking Hephaestus; Iris's skill pages call Agora. Moving an installation: run Agora's migrations, then `pnpm import:hephaestus` in `agora/` once, before skills are written in Agora.

Versions travel inside the event, files included, instead of in Loculus by reference as first planned: a version is at most 1 MiB, Loculus's files belong to a project while skills belong to the organization, and Hephaestus then never has to fetch anything to run one.

### Added for learning (Proposal)

- **Usage:** the activity log already shows each `skill` / `skill_read` call; `task.outcome-recorded` (`learning.md`) carries the skill versions an execution read, so Kriterion can tell which skill versions were used in which outcomes.
- **Quality per skill version:** Kriterion keeps, per skill version, how often it was read and how the executions that read it went (verification rounds, review outcomes, feedback, cost), compared with executions of the same template that didn't. Iris shows it on the skill page.

## Phase 4: evolution (design)

Designed in `skill-evolution.md` (2026-12-28), which replaces the proposal that was here: a curator agent's extraction tasks propose **candidates** (Agora), checked and tried as a **trial agent version** against the published one in a paired **evaluation comparison** (Kriterion) on a held-out target suite and a regression suite, reviewed by a person with `agent:publish`, published as a skill version with its provenance, and drafted into new agent versions that people publish; signals (opportunities, struggling skills, quality per skill version) come from Kriterion's outcomes.

## Permissions

Skills keep the agent permissions: `agent:read` to read, `agent:write` to write versions and propose candidates, `agent:publish` to publish candidates and the agent versions that pin them. Extraction tasks run as service accounts like all tasks, so an agent can propose a skill but never publish one.

## Open questions

- Project-level skills: needed, or are project specifics always knowledge?
- Evolution's own questions are in `skill-evolution.md`.
