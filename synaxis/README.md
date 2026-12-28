<h1 align="center">Synaxis</h1>

<p align="center"><em>A <em>synaxis</em> is a gathering, an assembly: the meetings of Aether-os.</em></p>

Synaxis holds an organization's meetings and conversations for [Aether-os](../CLAUDE.md): a project's, or the organization's own (perhaps a department's or a team's). A meeting has its people, guests, agents and at most one council, an agenda, the work and knowledge it's about, and the calls it happens in. Later steps add the bots that join those calls, recordings and transcripts, and knowledge proposed from them.

## What it does (step 1)

- **Meetings:** scheduled, started, ended or cancelled, with a title, purpose, schedule and time zone, agenda, context (Ergon's work, Seshat's and Episteme's knowledge, earlier meetings) and what may be kept of them (transcript, audio, video).
- **Participants:** the organization's persons (from Polis), guests when the organization allows them, agents and a council, each with a role.
- **Channels:** links to calls on Zoom, Google Meet, Microsoft Teams or elsewhere, live while the meeting is.
- **Settings per organization:** the most a meeting may keep, whether guests may take part, the bot's name.
- **Live:** each meeting's changes as server-sent events, which Iris's meeting page follows.

The design is in [`docs/synaxis.md`](../docs/synaxis.md); the service's layout is in [`CLAUDE.md`](CLAUDE.md).
