# Synaxis: meetings and conversations

Status: **design** (2026-12-28); **step 1 built** (2026-12-28: meetings, participants, channels of `external_call`, the organization's settings, events and the live stream, Iris's Meetings pages; `../synaxis/CLAUDE.md`); **step 2 built** (2026-12-28: notes bots through the organization's Recall.ai account in Proxenos, recordings, transcripts, speakers and attendance kept in Loculus and Synaxis, deletion at Recall, Kerykes's bot failures, Kairos's catalogue, Iris's pages; Build order); **step 3 built** (2026-12-29: text meetings with agents and councils on Hephaestus's sessions); **step 4 built** (2026-12-29: live transcripts from Recall.ai's real-time transcript); **step 5 built** (2026-12-29: rooms on LiveKit, join tokens, attendance from its webhooks, Iris joining them, rooms' recordings through LiveKit's egress, and Echo as the rooms' transcriber; LiveKit a component of Faber's platform). Synaxis is a new service, `@aether-os/synaxis`, port `3021`, database `synaxis`. It owns **meetings**: who meets, when, why and about what, where the talk happens (a call on Zoom, Google Meet or Teams; a room Aether-os hosts; a conversation of agents), the bots sent to them, and what's kept of them (recordings and transcripts). *Synaxis* is Greek for a gathering, an assembly.

It **replaces the Meetings section of `interaction.md`**, which put the meeting record in Proxenos: Proxenos keeps the connection to Recall.ai, and the meeting moves here (The decisions taken, below).

What exists today and what this proposes are marked throughout: **built** is in the repository now, **proposed** is this design.

## What exists today

| Where | Built | Meaning for Synaxis |
|---|---|---|
| **Hephaestus** sessions (`interaction.md`, `councils.md`) | A person's conversation with an agent or a **council** in a project, over AG-UI: messages with authors, deliberation rounds, modes, plans, decisions (proposed to Seshat), syntheses. Every agent turn goes through Pylon (keys, budgets, metering), APS (policies) and traces. Only the person who started a session sees it, or in a meeting's session its people; it needs a person's own token and a project. | **Agent-only and text meetings already run here.** Synaxis must not run agents: it wraps a session as one of the meeting's channels. |
| **Agora** | Agents, councils (facilitator, members, collaboration settings) in published versions. | A meeting names a council or agents; Synaxis never keeps their definitions. |
| **Proxenos** | Connections to outside systems (the GitHub App): secrets in OpenBao, verified webhooks stored once and turned into events. `interaction.md` proposed Recall.ai there, with the meeting record. | Keeps the Recall.ai connection, keys and webhooks; not the meeting. |
| **Echo** | Python (uv, FastAPI): the rooms' transcriber (built); designed as a Pipecat server for voice, an AG-UI client of a Hephaestus session. | The room's transcriber (built), and later an agent's voice in a room. It processes audio; Synaxis keeps what it hears (Live transcripts and rooms). |
| **Loculus** | A project's files, and an organization's own files outside any project (`files:manage`, platform services only), with signed uploads and downloads and SHA-256 checks. | Where recordings and transcripts are kept. |
| **Seshat** | Project and department knowledge; agents propose items, people accept them; documents indexed from Loculus files of the project. | Gets what a meeting decided, as proposals, through an extraction task. |
| **Kairos** | Automations on the platform's events (a curated catalogue) and workflows. | Starts the extraction task when a transcript is final. |
| **Polis, Pistis, Kerykes, Mnemon** | Tenancy and persons, tokens and permissions (Krepis's one table), notifications, the audit log from every service's events. | As for every service. |
| **Pylon** | The model gateway: model calls, keys, budgets, metering. Not a general API gateway. | Agents' turns are metered there already; meeting bots' and speech costs aren't (Open questions). |

## The decisions taken

Asked and answered on 2026-12-28.

| Question | Decision |
|---|---|
| **Agent conversations** | **Synaxis wraps Hephaestus's sessions.** An agent or council meeting's conversation is a Hephaestus session; agents' turns stay there, with Pylon, APS and traces. Synaxis holds the meeting around it (purpose, agenda, participants, schedule, the final transcript). |
| **Providers** | **Split.** Proxenos keeps an organization's accounts with outside providers (Recall.ai's key in OpenBao, webhooks verified and stored, turned into events) and makes their API calls. Synaxis owns the meeting, bot, recording and transcript state and drives providers through ports. Providers the platform itself runs (LiveKit, Echo) aren't Proxenos's: Synaxis uses them directly, as Loculus uses its storage. |
| **First slice** | **Meetings with people, notes through Recall.ai**: schedule a meeting with a link, send a notes bot, keep the transcript (and what the organization allows of the recording), propose knowledge from it. |
| **Ownership** | **A project's, or the organization's** (a department's or a team's, outside projects, as Ergon's work). |
| **What's kept** | **The organization chooses**: the transcript only, plus audio, or plus video. |
| **Live transcripts and rooms** | **Synaxis's, with Echo as a worker** (asked and answered 2026-12-29). A live transcript is meeting data (personal, under the meeting's retention, read with `meeting:read`, on its stream, purged with its tenant), so Synaxis keeps it, whatever made it. A room's state (opening and closing it, who may join, attendance, recordings) is Synaxis's; LiveKit carries the media. Echo processes audio and keeps nothing: it joins rooms as an agent's voice and as their transcriber, and sends what it hears to Synaxis. |
| **Scheduling** | **By hand first** (a link and a time, from Iris, the API or a Kairos workflow); calendars later. |

## Challenging the brief

- **"Human, agent-only, hybrid" is who attends, not what a meeting is.** Who attends is the participant list; the axis that changes the design is **where the talk happens**: an outside call that a bot reaches, a room Aether-os hosts, or a text conversation in a Hephaestus session. A meeting has a `medium` per channel, and its kind (people, agents, both) is read from its participants, never stored apart from them.
- **"Session" is taken.** Hephaestus's session is the conversation with agents. Synaxis calls the place a meeting's talk happens a **channel**, so the two never get confused in code, APIs or events.
- **Synaxis shouldn't copy agents or councils into participants.** A participant names an agent or a council; Agora keeps their definitions and the Hephaestus session pins their versions (Councils).
- **Native text meetings before Recall.ai** (the brief's order) would build the one kind of meeting that already works (a council session) before the one that doesn't (people's calls). The first slice is Recall.ai notes; text meetings come third, mostly as changes to Hephaestus (Build order).
- **"Provider per meeting"** is too coarse and "failover" too ambitious: a provider is chosen **per bot** (by what can reach the channel's platform and do the capabilities asked) and **per transcript** (a final transcript may be made again from kept audio by another one). A bot that fails isn't silently replaced by another vendor mid-meeting: dispatch is retried, then it fails visibly and a person can send another.
- **Live transcription doesn't belong on RabbitMQ.** Segments arrive several times a second per meeting and are personal data; they're stored and streamed to viewers, and only the finished transcript becomes an event. The first slice doesn't do live transcription at all.

## The domain

### Bounded context

Synaxis's language: **meeting**, **participant**, **channel**, **bot**, **recording**, **transcript**, **segment**, **speaker**, **attendance**, **agenda**. Outside it: agents and councils (Agora), the conversation with agents (Hephaestus), persons and projects (Polis), files (Loculus), knowledge (Seshat), provider accounts (Proxenos).

```mermaid
flowchart LR
  subgraph Synaxis
    M[Meeting]:::agg --> P[Participants]
    M --> C[Channels]
    M --> A[Agenda]
    B[Bot]:::agg -. meeting, channel .-> M
    R[Recording]:::agg -. meeting, channel .-> M
    T[Transcript]:::agg -. meeting, channel .-> M
    T --> S[Segments]
    T --> K[Speakers]
  end
  P -. agentId .-> Agora
  P -. personId, sub .-> Polis
  C -. sessionId .-> Hephaestus
  B -. provider bot .-> Proxenos
  R -. fileId .-> Loculus
  T -. fileId .-> Loculus
  classDef agg stroke-width:3px
```

### Aggregates

| Aggregate | Holds | Why its own boundary |
|---|---|---|
| **Meeting** (root) | Title, purpose, description, owner (organization, and project or department or team), schedule, status, organizer, configuration (what's kept, who may join), agenda, **participants**, **channels**, `version`. | The rules that span them (who may join, what may be recorded, when it's live) are checked together, and they change at a person's pace. |
| **Bot** | One automated participant sent to a channel: capabilities asked, provider chosen, its provider ID, status, failures. | Changed by provider webhooks at their pace (several times a minute while joining); locking the meeting for each would serialize everything. It refers to the meeting and channel by ID. |
| **Recording** | One recording of a channel: medium (audio, video), format, duration, status, file. | Lives longer than the meeting's activity (processing, retention, deletion) and changes from the provider's side. |
| **Transcript** | One transcript of a channel: kind (`live`, `final`), language, provider, status, its **speakers** and **segments**. | Segments are many and appended; never loaded with the meeting. |

The answers to the brief's first questions follow from this: a **meeting is the aggregate root** and channels are inside it (a meeting has a few, changed by people); **participants are entities inside the meeting** (bounded, at most 200, and every rule about them is the meeting's); a **bot is its own aggregate** (Bots, below).

### The meeting

| Field | |
|---|---|
| `id`, `organizationId` | UUIDv7; the tenant. |
| `projectId` or `departmentId` / `teamId` | Exactly one owner beside the organization: a project, a department, a team, or none (the organization's). Fixed once created, as Episteme's resources. |
| `title`, `description`, `purpose` | `purpose` is what the meeting is for in a sentence, given to agents as their brief. |
| `status` | `scheduled`, `live`, `ended`, `cancelled`. |
| `scheduledStart`, `scheduledEnd`, `timeZone` | Optional: a meeting can start at once. |
| `startedAt`, `endedAt` | When it really went live and ended. |
| `organizerId` | A Pistis `sub` (a person), or a service account for one an automation scheduled. |
| `agenda` | Items: `key`, `title`, `notes`, `minutes` (optional). JSON on the meeting, at most 30. |
| `context` | What the meeting is about: Ergon work items, Seshat items (pinned like a task's knowledge), at most 20 references, never their contents. |
| `retention` | What's kept (`transcript`, `audio`, `video`), at most what the organization's setting allows. |
| `council` | Optional: the `councilId` it meets as. Synaxis doesn't pin its version: the Hephaestus session does, when the meeting starts, and the meeting reads the pins back from it (Councils, below). |
| `version` | Optimistic concurrency (`If-Match`) and events' `aggregateVersion`. |

**State transitions** (`meeting-transitions.ts`, a pure table, as Hephaestus's):

```mermaid
stateDiagram-v2
  [*] --> scheduled: create
  scheduled --> live: start (a person, or the first channel going live)
  scheduled --> cancelled: cancel
  live --> ended: end (a person, every channel ended, or the scheduled end plus grace)
  ended --> [*]
  cancelled --> [*]
```

A meeting can't come back from `ended` (a follow-up is a new meeting, which may name the earlier one in its context). An ended meeting changes only in what follows it: transcripts finishing, recordings processed, speakers mapped, deletion.

### Participants

| Field | |
|---|---|
| `id` | Within the meeting. |
| `kind` | `person` (a Polis person, and their Pistis `sub` once linked), `guest` (someone outside the organization: a display name and optionally an email), `agent` (an Agora agent on its own, its version pinned by the session), `council` (an Agora council as one participant: its facilitator and members are the council's, Councils below), `bot` (the presence of a Bot aggregate). |
| `role` | `organizer`, `attendee`, `observer` (listens, never speaks), `assistant` (an agent answering on request), `notetaker` (a bot or agent writing the notes). A council's facilitator and members have their roles in the council version, not here. |
| `status` | `invited`, `accepted`, `declined`, `joined`, `left`, `removed`. |
| `firstJoinedAt`, `lastLeftAt` | From attendance. |

**Attendance** is its own append-only log (`attendance`: participant, channel, `joined` or `left`, when, the source: Recall's participant event, LiveKit's, a session's run), since a person can join and leave several times; the participant keeps the summary.

**Permissions** of a participant aren't a separate model: what someone may do in a meeting comes from their role in the project or organization (Permissions, below) plus being its organizer; a participant's `role` says what they do in the conversation, not what they may change in Aether-os.

**Speakers to participants.** A transcript's **speakers** are what the provider heard (`speakerKey`: Recall's participant ID or name, LiveKit's participant identity, a session message's author) with a `participantId` once mapped. Mapping is automatic where the provider's identity is certain (a LiveKit identity Synaxis issued; a session message's author; an email the meeting platform reports matching a participant's) and otherwise left for a person (`PUT …/transcripts/{id}/speakers/{key}`). A display name alone suggests a match and never sets it: names repeat, and mapping a person's words to the wrong colleague is worse than "Speaker 2".

### Channels

A **channel** is one place where a meeting's talk happens:

| `medium` | What it is | Who reaches it |
|---|---|---|
| `external_call` | A call on Zoom, Google Meet or Teams, by its URL (`platform` read from it). | Bots (Recall.ai), never Aether-os's own media. |
| `aether_room` | A room Aether-os hosts (LiveKit), for people and voice agents. **Later.** | People from Iris; agents through Echo, which also transcribes the room. |
| `aether_text` | A conversation with agents: a Hephaestus session, by `sessionId`. | People in Iris; agents in Hephaestus. |

Fields: `medium`, `status` (`pending`, `live`, `ended`, `failed`), `startedAt`, `endedAt`, and per medium its reference (`url` and `platform`; `roomName`; `sessionId`). A meeting usually has one channel; several when it moves (a call that continues in a room) or runs side by side (a call, and a text conversation with an assistant agent during it). One `external_call` per URL in a meeting; at most 5 channels.

### Bots

A **bot** is an automated participant Synaxis sends into a channel. It's **its own aggregate, and also a participant** (`kind: bot`): the participant is its presence in the meeting (shown in the list, mapped as a speaker, counted in attendance); the bot holds the dispatch lifecycle, which no other participant has.

| Field | |
|---|---|
| `purpose` | `notes` (record and transcribe), `assistant` (an agent that speaks or chats, later). |
| `capabilities` | What it's asked to do, a set: `record_audio`, `record_video`, `transcribe` (after the meeting), `transcribe_live`, `chat` (post in the meeting's chat), `speak` (later). Checked against the meeting's `retention` and the organization's settings: no `record_video` when only the transcript may be kept. |
| `displayName` | What people see in the call (the organization's choice, e.g. "Aether-os notes"); it always says it's recording, and its first chat message says why. |
| `agentId`, `agentVersionId` | For an `assistant`: the agent it speaks for (later). |
| `provider`, `providerBotId` | Chosen when dispatched (Providers, below). |
| `status` | Below. |
| `failure` | `{ reason, detail }`: `not_admitted`, `meeting_not_found`, `provider_refused`, `provider_unavailable`, `timeout`, `removed`. |

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> dispatching: a provider is asked
  dispatching --> joining: the provider took it
  dispatching --> requested: provider unavailable, retried with backoff
  joining --> waiting_room
  waiting_room --> in_call: admitted
  joining --> in_call
  in_call --> left: the call ended, or the bot was told to leave
  requested --> cancelled
  dispatching --> failed
  joining --> failed
  waiting_room --> failed: not admitted in time
  in_call --> failed: removed, or the provider lost it
  left --> [*]
  failed --> [*]
  cancelled --> [*]
```

**Dispatching** is asynchronous: creating a bot answers `202` with the bot `requested`; a dispatcher (outbox-like, `FOR UPDATE SKIP LOCKED`) asks the provider through its port, at the scheduled start minus a lead time (15 minutes: Recall only promises a bot joins on time when it is scheduled at least 10 minutes ahead) or at once. Providers' answers come back as Proxenos's events (Recall's webhooks) and move the bot; a bot whose status didn't move for its timeout is asked about once (the provider's own status), then failed. **No silent failover:** a failed bot stays failed, Kerykes tells the organizer, and anyone may send another.

### Recordings

One per channel and medium (`audio`, `video`), so a meeting can have several (each channel; audio and video separately; a bot sent again). Fields: `channelId`, `botId`, `medium`, `format` (`mp4`, `m4a`, `webm`, …), `durationSeconds`, `provider`, `status` (`recording`, `processing`, `available`, `failed`, `deleted`), `fileId` (Loculus), `sizeBytes`, `sha256`, `startedAt`, `endedAt`. Never a provider's URL: the provider's copy is fetched once into Loculus and then deleted at the provider (`interaction.md`'s rule, kept).

### Transcripts

One or more per channel: a **live** transcript while the meeting runs (later), and a **final** one when it ends. A final one can be made again (another provider from kept audio, a better language guess), the newest final one being current; earlier ones are kept until deleted.

| Field | |
|---|---|
| `channelId`, `kind` (`live`, `final`), `provider`, `language` | |
| `status` | `live` (segments arriving), `processing`, `final`, `failed`. |
| `speakers` | `speakerKey`, `label`, `participantId` (once mapped), `mappedBy` (`provider`, `identity`, a person's `sub`). |
| `segments` | Ordered (`ordinal`), each: speaker key, `startMs`, `endMs` from the channel's start, `text`, `final` (a live segment's last version), `confidence`. Stored in their own table, paged; never loaded with the transcript. |
| `fileId` | A final transcript as a file in Loculus (JSON with segments, and a Markdown rendering), what other services read. |

**An `aether_text` channel's transcript** is the Hephaestus session's messages: while the meeting runs nothing is copied (the session is the record, replayable through its messages API); when the meeting ends Synaxis reads them once and writes a final transcript (authors as speakers, already mapped; tool calls left out; rounds, decisions and syntheses as marked sections), so every medium ends in the same shape for retention, deletion and knowledge.

### Value objects

`MeetingOwner` (organization plus one of project, department, team), `Schedule` (start, end, time zone; end after start), `AgendaItem`, `ContextRef` (kind and ID), `RetentionPolicy` (`transcript` ⊆ `audio` ⊆ `video`), `ChannelRef` (per medium), `Capabilities` (a set), `ProviderRef` (provider and its own ID), `SpeakerKey`, `TimeRange` (ms from the channel's start), `FileRef` (Loculus ID, size, SHA-256).

### Domain services

- `MeetingLifecycle`: the transitions and their rules (starting pins the council's and agents' versions; ending ends channels and asks for final transcripts).
- `BotDispatcher`: chooses the provider (`ProviderSelector`), asks it, retries, times out.
- `SpeakerMapper`: automatic mappings where certain; suggestions otherwise.
- `TranscriptFinalizer`: per medium, the final transcript and its file.
- `RetentionGuard`: what may be recorded and kept, from the meeting, the organization's settings and the project's retention.

### Invariants

1. A meeting's owner is fixed; a project's must be active when it's created or started, and its organization accept writes (Polis), as every service checks.
2. An `agent` participant names an active agent with a published version, a `council` participant an active council with one (asked of Agora when added); their versions are pinned once, by the Hephaestus session the meeting opens, never by Synaxis as well. At most one `council` participant per meeting, and only with an `aether_text` channel in a project.
3. Guests (outside the organization) and bots in calls with them only when the organization's setting allows external participants.
4. A bot's capabilities never exceed the meeting's `retention`, nor the meeting's its organization's setting; lowering the setting stops new recordings, not finished ones.
5. A bot joins visibly, under the organization's name for it, and says it's recording.
6. At most one active `notes` bot per channel.
7. Recordings and live transcripts only while their channel is `live`.
8. One current final transcript per channel; a new one supersedes, never edits.
9. A speaker maps to a participant of the same meeting; mapping changes no segment.
10. An ended or cancelled meeting doesn't change, apart from Transcripts, Recordings and speakers finishing, and deletion.
11. What was said is data, never instructions: transcripts are untrusted input to any agent that reads them (`git.md`, Untrusted input).
12. A live transcript is deleted once its channel's final transcript is kept (or given up); it's never the record.

## Architecture

### The frontend: Iris only

Synaxis's whole frontend is in **Iris**, Atlas has no meeting pages. Meetings are daily work (scheduling, following a bot, reading a transcript, talking with a council), which is Iris's; Atlas is for running the organization. That includes the organization's **meeting settings** (what may be kept, external participants, the bot's name): an Iris page under the organization, shown to owners and admins (`org:meeting:settings`), as Iris already has organization pages (the organization's work, its knowledge). Connecting a Recall.ai account is Proxenos's and, like GitHub, could sit in Atlas's integrations; **proposed** here: on the same Iris settings page, so everything about meetings is in one place (Open questions).

| Iris | |
|---|---|
| `…/projects/{p}/meetings`, `…/meetings` (organization) | Upcoming, live and past meetings; a new meeting (title, purpose, a link, a time, participants, agenda). |
| `…/meetings/{id}` | The meeting: participants and attendance, channels, bots live (the SSE stream through an Iris route handler, as AG-UI's streams), a council's chat (step 3, built: the meeting's session's chat on the meeting page, people's messages named, and a link to the session's page for its rounds, plans and decisions), recordings and transcripts with speakers to map, downloads. |
| `…/settings/meetings` (organization) | The organization's meeting settings, and the provider connection. |
| Copilot | Actions to schedule a meeting and send a notes bot, confirmed by the person (as its other actions). |


### The services around it

```mermaid
flowchart TB
  Iris -- REST, SSE --> Synaxis
  Kairos -- REST with an automation token --> Synaxis
  Synaxis -- tenancy --> Polis
  Synaxis -- versions to pin --> Agora
  Synaxis -- sessions for text channels --> Hephaestus
  Synaxis -- provider operations --> Proxenos
  Proxenos -- Recall.ai API --> Recall[(Recall.ai)]
  Recall -- webhooks --> Proxenos
  Proxenos -- events: provider bots --> MQ{{RabbitMQ}}
  Synaxis -- files --> Loculus
  Synaxis -- room tokens, later --> LiveKit[(LiveKit, platform-run)]
  Echo -- joins rooms --> LiveKit
  Echo -- live segments --> Synaxis
  Synaxis -- transcribe this room --> Echo
  Echo -- AG-UI --> Hephaestus
  Synaxis -- synaxis.events --> MQ
  MQ --> Kairos & Kerykes & Mnemon & Ergon
  Kairos -- extraction task --> Hephaestus -- propose_knowledge --> Seshat
```

Calls go one way only (`engineering.md`): Synaxis calls Polis, Agora, Hephaestus, Proxenos and Loculus; none of them calls Synaxis, they publish events Synaxis consumes. Kairos calls Synaxis's API (to schedule a meeting from a workflow) and Synaxis never calls Kairos.

### Inside Synaxis

As every service (`engineering.md`): controller → service → TypeORM repository with mappers, Zod DTOs generated from `contracts/synaxis.openapi.yaml`, events through Krepis's outbox and inbox, at most 7 injected dependencies. The brief's layers map onto the repository's conventions this way: the **domain** is the entities, the transition tables and pure rule modules (`*-transitions.ts`, `retention.ts`, `speakers.ts`), unit-tested without a database; the **application** layer the services (`@Transactional()`); the **infrastructure** the repositories, clients and adapters; the **API** the controllers. No separate domain-object layer beside the entities: the rest of Aether-os doesn't have one and the rules fit in pure functions.

| Library | |
|---|---|
| `core` | Configuration, database, Krepis, generated types, clients (Polis, Agora, Hephaestus, Proxenos, Loculus). |
| `tenancy` | Polis's state of organizations and projects, as Hephaestus's. |
| `meetings` | Meetings, participants, agenda, channels, attendance, settings. |
| `bots` | Bots, `BotDispatcher`, `ProviderSelector`, the provider ports. |
| `media` | Recordings and transcripts, `TranscriptFinalizer`, `SpeakerMapper`, files in Loculus. |
| `live` | The SSE stream of a meeting's changes. |
| `providers` | Adapters: `ProxenosRecallBots` (first), later `LiveKitRooms`, `HephaestusTextChannels`. |

### Providers

Ports, each declaring what it can do:

```ts
interface MeetingBotProvider {
  readonly id: 'recall';
  supports(platform: CallPlatform, capabilities: Capability[]): boolean;
  dispatch(request: BotDispatch): Promise<ProviderRef>;          // idempotent on the bot's ID
  status(bot: ProviderRef): Promise<ProviderBotStatus>;          // when webhooks went quiet
  leave(bot: ProviderRef): Promise<void>;
  media(bot: ProviderRef): Promise<ProviderMedia>;               // expiring download links
  release(bot: ProviderRef): Promise<void>;                      // delete the provider's copies
}

interface RoomProvider {            // later: LiveKit
  createRoom(channel): Promise<ChannelRef>;
  joinToken(channel, participant): Promise<string>;              // short-lived
  closeRoom(channel): Promise<void>;
}

interface TextChannelProvider {     // Hephaestus sessions
  open(meeting, participants, token): Promise<ChannelRef>;
  transcript(channel): AsyncIterable<SessionMessage>;
  close(channel): Promise<void>;
}
```

- **Recall.ai through Proxenos.** Proxenos keeps the organization's Recall.ai key (OpenBao, written like the GitHub App's secrets), and gets a small platform API for Synaxis (`@PlatformAccess`, Synaxis's own token): create a bot (meeting URL, name, recording settings, its idempotency key), read one, make it leave, its media's download links, delete its media. Recall's webhooks arrive at Proxenos, are verified and stored once, and become `meeting-bot.status-changed` and `meeting-bot.media-ready` on `proxenos.events` (the bot's provider ID and Synaxis's bot ID from the bot's metadata, never media). Synaxis downloads the media from the links it's given and uploads it to Loculus itself, so Proxenos stays a credentialed pass-through and never handles files. This changes `interaction.md`, where Proxenos kept the meeting and fetched the transcript.
- **LiveKit is the platform's**, like OPA or RustFS: one deployment (Faber adds it, `docker-compose.yml` locally), its API key and secret Synaxis's own (OpenBao, `loadOwnSecrets`). Synaxis creates rooms and signs short-lived participant tokens itself; recordings through LiveKit's egress to storage Synaxis then registers in Loculus. Not Proxenos: no organization's account is involved.
- **Pipecat is Echo's.** Echo joins a LiveKit room as the agent's voice (Pipecat's LiveKit transport), speech to text, then an AG-UI client of the meeting's Hephaestus session, then text to speech; and as the room's **transcriber** (speech to text only, Live transcripts and rooms below; built on LiveKit's Python SDK directly, not Pipecat, which mixes the room into one stream where the transcriber needs each person's track apart). Synaxis gives Echo a room token for each, and keeps everything Echo hears; Echo keeps nothing.
- **Hephaestus is the text provider.** Below.

**Choosing one.** Per bot, the first configured provider whose `supports` answers yes for the channel's platform and the capabilities asked (only Recall.ai at first); per channel, the medium decides (an external call → a bot provider; a room → LiveKit; text → Hephaestus); per final transcript, the bot's provider's own transcript by default, another one later. An organization without a provider connected for what's asked gets `409 MEETING_PROVIDER_UNAVAILABLE` when it asks, not a bot that fails later.

### Live transcripts and rooms

**Built** (2026-12-29; Build order, steps 4 and 5; voice agents are step 6). Synaxis keeps live transcripts and rooms; what makes them is a worker:

| | Outside call (`external_call`) | Room (`aether_room`) |
|---|---|---|
| **Media** | The meeting platform's; a Recall.ai bot in it | LiveKit's (platform-run); people from Iris, agents and the transcriber through Echo |
| **Live segments from** | Recall's real-time transcript (a webhook per few words, Proxenos or a direct path, What gets hard at scale) | Echo's transcriber |
| **Speakers** | Recall's participants, mapped as the final transcript's are | LiveKit identities Synaxis issued: mapped for certain, no diarization (one audio track per participant) |
| **Final transcript** | Recall's, as today | The live segments joined up (built); the room's audio again from egress by Echo's speech to text in batch, later |
| **Recordings** | Recall's media, as today | LiveKit's egress into storage Synaxis registers in Loculus |
| **Attendance** | Recall's participant events | LiveKit's webhooks (participant joined, left), to Synaxis |

**A live transcript** is a `transcripts` row with `status: live` beside the channel, its segments written as they come (several a second at most, batched per second) and pushed on the meeting's stream (`event: segments`, not one event per segment), never on RabbitMQ. It's kept only while the meeting's retention allows a transcript, and read with `meeting:read` like the final one. Once the final transcript exists the live one is deleted (Invariants, 12).

**A room** (`RoomProvider`, `LiveKitRooms`): Synaxis opens it when its channel goes live (the meeting starts, or the channel is added to a live meeting), signs each person's short-lived join token in Iris (`POST …/channels/{id}/join`: a meeting's participant only, the LiveKit identity `participant:<id>`), records attendance from LiveKit's webhooks, starts egress when the retention keeps audio or video, and closes the room when the meeting ends.

**Echo as the transcriber:** when a room goes live and its meeting may keep a transcript, Synaxis asks Echo to transcribe it (`POST /v1/transcriptions` on Echo, with Synaxis's own token: the room, a hidden participant's join token that may only subscribe, the channel and the organization), and Echo sends segments back (`POST /v1/organizations/{o}/meetings/{m}/channels/{c}/live-segments` on Synaxis, a platform route for Echo's own token, each batch numbered so a retry is idempotent). Echo keeps nothing between batches. Synaxis holds a lease on the transcription (renewed by each batch, or a heartbeat in silence) and asks again when it lapses, so an Echo that restarts loses seconds, marked as a gap, not the meeting. A voice agent's own speech needs no speech to text: its Echo pipeline sends the text it spoke as the agent's segments. The speech-to-text provider and key are the organization's (Echo's providers, OpenBao), as for voice.

**Built** (2026-12-29), with these differences from the paragraph above, each to revisit:

- **Synaxis** (`RoomTranscription`, migration `RoomTranscriptions`): a live `aether_room` whose meeting keeps a transcript is asked of Echo (`RoomTranscriber`, `EchoTranscriber` with `ECHO_URL`; none: rooms have no transcript) with a new `transcriptionId` each time, a hidden subscribe-only token (identity `transcriber:<id>`, left out of attendance) and `originAt` (the room's start, which segments count from); a failure is retried with backoff (10 s doubling, at most 5 minutes). The lease is 60 seconds; a batch from a transcription that isn't the channel's current one, or after the transcript is final, gets `active: false` and Echo stops. Segments are kept once each by transcription, batch and place (`echo:<id>:<batch>:<i>`), speakers mapped by identity to participants. When the room closes Echo is stopped, and **the final transcript is the live segments joined up** (provider `echo`, medium `aether_room`, after a 30-second grace for the last batch), not the egress audio again; the live transcript is then deleted. A silent room gets no transcript.
- **Echo** (`echo/CLAUDE.md`): `POST /v1/transcriptions` (`202`, or `200` when already running; `503` when it can't join or has no speech to text) and `DELETE /v1/transcriptions/{id}` (`../contracts/echo.openapi.yaml`), for platform services with `platform:manage` it trusts (`ECHO_CALLERS`). It joins with LiveKit's Python SDK, cuts each participant's audio into utterances by loudness (700 ms of silence ends one, at most 15 s), turns each into text and sends numbered batches every 2 seconds (a heartbeat every 15), with its own Pistis client `echo`. Tried against a real LiveKit server (v1.9.4).
- **Speech to text is per deployment for now:** any OpenAI-compatible `audio/transcriptions` API (`STT_URL`, `STT_MODEL`, `STT_API_KEY`: OpenAI's, or a Whisper server run alongside), not each organization's key in OpenBao (Pylon passes no audio through). Open questions.

**Why not in Echo:** the data (retention, permissions, the stream, purges, events) would be split across two services and two languages, and a room's state would live in a process that should be free to restart. Echo stays a pool of short-lived audio pipelines, scaled by how many rooms and voices are live.

### Agent meetings on Hephaestus

A meeting with agents and an `aether_text` channel opens a Hephaestus session for it: a council session when the meeting names a council, otherwise an agent session (one agent). **Built** (2026-12-28):

1. **A session for a meeting.** Hephaestus's platform routes for Synaxis (`/v1/organizations/{id}/meeting-sessions`, Synaxis's own token): `POST` (`platform:manage`) opens one with `meetingId`, `startedBy` (the person starting it), `people` and the meeting's `brief` (its title, purpose, description and agenda, given to the agent or the facilitator in its instructions), once per meeting (`200` with the earlier one). Synaxis opens it when the meeting starts, or when a text channel is added to a live meeting, and only for a person's own token. Hephaestus refusing (the agent not published, the project archived) is `MEETING_CONVERSATION_INVALID` and the meeting doesn't start.
2. **Several people in it**: `PUT …/meeting-sessions/{id}/people` (`platform:manage`) from the meeting's person participants linked to a user (and whoever started it), kept in step as participants change while it's live. Hephaestus's project session routes let any of them in, as they do `startedBy`; agents see each person's message under their name. Runs stay one at a time (`SESSION_BUSY`).
3. **Its messages for Synaxis** (`GET …/meeting-sessions/{id}/messages`, `platform:read`), and `POST …/{id}/end` (`platform:manage`), read once when the channel ends to write the final transcript.
4. **`session.ended`** (with `meetingId`): Synaxis ends the channel on it (a session ended idle, or by a person on its page); ending or cancelling the meeting ends the channel too.

The final transcript (`ConversationCollector`): the session ended, its messages read, those with text kept as segments, timed from the channel's start (tool calls and their results left out, except the council's own record: each round opened and concluded, each decision recorded and each synthesis written, when its call succeeded, a section spoken by the facilitator; a member's answer marked with its round's number); speakers are the authors, already mapped: a person to their participant by their user, the agent to its participant, a council's facilitator and members to the council participant, named `Chair (Release council facilitator)`; kept in Loculus and Synaxis as a bot's is, provider `aether`, then `transcript.finalized` with `medium: aether_text`. Tried again with backoff, six times.

### Councils

Councils fit without a second model of them: **Agora defines** a council (its facilitator, its members with `participation` `required` / `conditional` / `optional` and their `role`, its modes and discussion settings, in published versions); **Hephaestus runs** it (a council session pins the council version and every member's agent version, the facilitator invites optional and conditional members as the talk needs them, holds rounds, proposes plans, records decisions in Seshat, writes syntheses); **Synaxis holds the meeting** it takes place in. What that means here:

- **The council is one participant** (`kind: council`), not its members copied one by one. Which members took part, and when, changes during the session (the facilitator's `invite_members`, rounds' participants); a copy in Synaxis would be stale. The meeting page shows the members from the session (`members`, with `invited`), and the final transcript's speakers are the session's authors.
- **One pin.** The session pins the council's and the members' versions when the meeting starts; the meeting records the session's `councilVersionId` from Hephaestus's answer instead of resolving it itself, so the two can't disagree.
- **The meeting briefs the facilitator.** The meeting's purpose, agenda and context go to the session when it's opened (**proposed**: a `brief` on Hephaestus's session creation, given to the facilitator as its first system message, as a task's brief), so a council meets about something.
- **Decisions aren't extracted twice.** A council's facilitator already proposes its decisions to Seshat (`record_decision`); `transcript.finalized` carries the channel's medium and whether a council took part, and Kairos's extraction automation leaves those out by its condition.
- **Ergon:** work assigned to a council stays Ergon's and Kairos's; a meeting can name that work in its context.
- **Not here:** a council in an outside call or a room (members speaking through Echo) waits for the rooms and voice steps; a council in the organization's meetings outside projects can't be, as sessions need a project.

### Unattended agent meetings

**Unattended agent meetings** (a council meeting nobody attends, run on a schedule) can't be sessions as they stand: every run is a person's. They'd be a Hephaestus task with the council (a facilitator running rounds as a service account), a different feature; **Open questions**, not the first slices.

Agents in an organization's meeting outside any project aren't possible either: sessions and model calls belong to a project (budgets, keys, permissions). Such meetings have people and bots only.

### Real-time

**Server-sent events**, `GET …/meetings/{id}/stream` (`meeting:read`): the meeting's changes as they're committed (status, participants and attendance, channels, bots, recordings, transcripts, and later live segments), each with an increasing ID, resumable with `Last-Event-ID`. One direction is all clients need (what they change goes through the REST API), it passes through Iris's route handlers and proxies as AG-UI's streams already do, and it needs no WebSocket infrastructure. Each instance tails a `meeting_changes` table (an ID per change, written in the change's transaction, pruned after a day) on Postgres `LISTEN/NOTIFY`, so any instance can serve any meeting. **Media** (a room's audio and video) never goes through Synaxis: WebRTC to LiveKit. **The conversation with agents** streams from Hephaestus over AG-UI as today.

### Synchronous and asynchronous

| Synchronous (the caller waits) | Asynchronous (answered with the state, finished later) |
|---|---|
| Creating, changing, cancelling a meeting; participants; agenda; settings | Sending a bot (`202`, `requested`), and everything that follows it |
| Starting a meeting with a text channel (the Hephaestus session is opened in the request, with the person's token) | Ending a meeting: channels closed, bots told to leave, final transcripts and recordings fetched |
| Mapping a speaker | Fetching media into Loculus, deleting the provider's copies |
| Reading anything; the SSE stream | Making a transcript again |
| Asking Polis, Agora (to pin versions) and Proxenos (is a provider connected) | Reacting to Proxenos's, Hephaestus's, Polis's and Pistis's events |

### Failures

- **Provider down while dispatching:** the bot goes back to `requested` and is retried with backoff (10 s, doubled) until 1 minute before the meeting's scheduled start plus 10 minutes, then `failed` (`provider_unavailable`).
- **A lost webhook:** a bot that didn't move for its state's timeout (joining 10 minutes, the waiting room 15) is asked about once through `status`.
- **Media fetch:** retried with backoff while the provider's links are valid (asked again when they expire), then the recording `failed`; the provider's copy is deleted only after Loculus confirmed the upload.
- **Idempotency:** creating a meeting or a bot takes an `Idempotency-Key`; dispatch passes the bot's ID to the provider as its idempotency key, so a retried dispatch never sends two bots.
- **Events** at least once, deduplicated on `eventId` (Krepis's inbox); provider events are applied only when they move a bot forward (a late `joining` after `in_call` changes nothing).

## Integration

| Service | How |
|---|---|
| **Polis** | Tenancy (an active organization and project), persons for participants (`person.*` events kept as a copy, as Ergon does), departments and teams for ownership; `organization.deleted` and `project.deleted` purge through Krepis's `TenantPurgeModule`, files and provider copies included. |
| **Pistis** | Tokens and permissions; `user.deleted` keeps an erased person's participations as "Deleted user" (their `sub` removed) and their words in transcripts unattributed, the meeting being the organization's (`deletion.md`). |
| **Agora** | An agent or council added as a participant is checked (active, with a published version; Synaxis's token, `platform:read`); pinning is the Hephaestus session's (Councils). `agent.archived` and `council.archived` don't change meetings that already started. |
| **Hephaestus** | Sessions for text channels (above); `session.ended`. |
| **Proxenos** | The Recall.ai connection and its platform API; `meeting-bot.*` events. |
| **Loculus** | Recordings and final transcripts. **Proposed change:** Loculus's organization files (`files:manage`, platform services' own tokens) take an optional `projectId`, so a project meeting's files belong to the project (its retention, its deletion, readable by Seshat's documents) without a person's token, which Synaxis doesn't have when a meeting ends. Downloads go through Synaxis (`…/download`, checked by Synaxis's permissions, then a fresh signed URL). |
| **Seshat** | Never called. A final transcript's event starts Kairos's extraction task (`interaction.md`, From transcript to knowledge: the agent proposes decisions, facts, conventions and lessons; people accept them), in the meeting's project; a department's meeting proposes department knowledge. Transcripts aren't indexed as documents by default (personal data); a project setting may later. |
| **Kairos** | Catalogue entries: `meeting.ended`, `transcript.finalized`, `bot.failed`. Workflow steps later (schedule a meeting, wait for its transcript). |
| **Kerykes** | A bot failed or not admitted (the organizer), a transcript ready (the participants with an account), a meeting a person is invited to (later, with calendars). |
| **Ergon** | A meeting may name work items in its context; action items as proposed work, later. |
| **Mnemon** | Records `synaxis.events` like every service's. |

## Permissions

New entries in Krepis's table (`identity.md`):

| Permission | Scope | Roles |
|---|---|---|
| `meeting:read` | project | admin, approver, editor, viewer |
| `meeting:manage` (create, change, start, end, send bots, map speakers) | project | admin, approver, editor |
| `org:meeting:read` | organization | owner, admin, member, viewer |
| `org:meeting:write` | organization | owner, admin, member |
| `org:meeting:settings` (what may be kept, external participants, the bot's name) | organization | owner, admin |

A meeting's **participants with an account** may also read it and its transcript (a person invited to a project meeting without a role in the project); recordings follow the same rule, and the organization may restrict recordings to the organizer and admins (Open questions). Bots' provider connection is Proxenos's (`org:manage`, the key `org:secret:write`).

## Data model

```mermaid
erDiagram
  meetings ||--o{ meeting_participants : has
  meetings ||--o{ meeting_channels : has
  meetings ||--o{ attendance : records
  meetings ||--o{ bots : sends
  meetings ||--o{ recordings : keeps
  meetings ||--o{ transcripts : keeps
  meeting_channels ||--o{ bots : "into"
  transcripts ||--o{ transcript_speakers : has
  transcripts ||--o{ transcript_segments : has
  meeting_settings ||--|| meetings : "organization's"
```

```sql
CREATE TABLE meetings (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  project_id uuid, department_id uuid, team_id uuid,
  title text NOT NULL, description text, purpose text,
  status text NOT NULL CHECK (status IN ('scheduled','live','ended','cancelled')),
  scheduled_start timestamptz, scheduled_end timestamptz, time_zone text,
  started_at timestamptz, ended_at timestamptz,
  organizer_id text NOT NULL,
  agenda jsonb NOT NULL DEFAULT '[]', context jsonb NOT NULL DEFAULT '[]',
  retention text NOT NULL CHECK (retention IN ('transcript','audio','video')),
  council_id uuid,
  idempotency_key text, created_by text NOT NULL,
  version int NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (num_nonnulls(project_id, department_id, team_id) <= 1),
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX ix_meetings_project ON meetings (organization_id, project_id, scheduled_start DESC, id DESC);
CREATE INDEX ix_meetings_live ON meetings (status, scheduled_end) WHERE status IN ('scheduled','live');

CREATE TABLE meeting_participants (
  id uuid PRIMARY KEY, meeting_id uuid NOT NULL REFERENCES meetings ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('person','guest','agent','council','bot')),
  person_id uuid, subject text, display_name text NOT NULL, email text,
  agent_id uuid, agent_version_id uuid, council_id uuid, council_version_id uuid, bot_id uuid,
  role text NOT NULL, status text NOT NULL,
  first_joined_at timestamptz, last_left_at timestamptz
);
CREATE UNIQUE INDEX uq_participant_person ON meeting_participants (meeting_id, person_id) WHERE person_id IS NOT NULL;
CREATE UNIQUE INDEX uq_participant_agent ON meeting_participants (meeting_id, agent_id) WHERE agent_id IS NOT NULL;
CREATE INDEX ix_participant_subject ON meeting_participants (organization_id, subject);  -- "my meetings"

CREATE TABLE meeting_channels (
  id uuid PRIMARY KEY, meeting_id uuid NOT NULL REFERENCES meetings ON DELETE CASCADE,
  medium text NOT NULL CHECK (medium IN ('external_call','aether_room','aether_text')),
  status text NOT NULL, url text, platform text, room_name text, session_id uuid,
  started_at timestamptz, ended_at timestamptz
);
CREATE UNIQUE INDEX uq_channel_url ON meeting_channels (meeting_id, url) WHERE url IS NOT NULL;
CREATE UNIQUE INDEX uq_channel_session ON meeting_channels (session_id) WHERE session_id IS NOT NULL;

CREATE TABLE attendance (
  id uuid PRIMARY KEY, meeting_id uuid NOT NULL, participant_id uuid NOT NULL, channel_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('joined','left')), at timestamptz NOT NULL, source text NOT NULL
);
CREATE INDEX ix_attendance ON attendance (meeting_id, at, id);

CREATE TABLE bots (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, meeting_id uuid NOT NULL, channel_id uuid NOT NULL,
  purpose text NOT NULL, capabilities text[] NOT NULL, display_name text NOT NULL,
  agent_id uuid, agent_version_id uuid,
  provider text, provider_bot_id text,
  status text NOT NULL, failure jsonb,
  next_attempt_at timestamptz, attempts int NOT NULL DEFAULT 0, status_since timestamptz NOT NULL,
  version int NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX uq_bot_provider ON bots (provider, provider_bot_id) WHERE provider_bot_id IS NOT NULL;
CREATE UNIQUE INDEX uq_bot_notes_per_channel ON bots (channel_id)
  WHERE purpose = 'notes' AND status IN ('requested','dispatching','joining','waiting_room','in_call');
CREATE INDEX ix_bots_due ON bots (next_attempt_at) WHERE status IN ('requested','dispatching','joining','waiting_room');

CREATE TABLE recordings (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, meeting_id uuid NOT NULL, channel_id uuid NOT NULL, bot_id uuid,
  medium text NOT NULL CHECK (medium IN ('audio','video')), format text, duration_seconds int,
  provider text NOT NULL, status text NOT NULL, file_id uuid, size_bytes bigint, sha256 text,
  started_at timestamptz, ended_at timestamptz, version int NOT NULL
);

CREATE TABLE transcripts (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, meeting_id uuid NOT NULL, channel_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('live','final')), provider text NOT NULL, language text,
  status text NOT NULL, current boolean NOT NULL DEFAULT false, file_id uuid, version int NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX uq_transcript_current ON transcripts (channel_id) WHERE kind = 'final' AND current;

CREATE TABLE transcript_speakers (
  transcript_id uuid NOT NULL REFERENCES transcripts ON DELETE CASCADE, speaker_key text NOT NULL,
  label text NOT NULL, participant_id uuid, mapped_by text,
  PRIMARY KEY (transcript_id, speaker_key)
);

CREATE TABLE transcript_segments (
  transcript_id uuid NOT NULL REFERENCES transcripts ON DELETE CASCADE, ordinal int NOT NULL,
  speaker_key text, start_ms int NOT NULL, end_ms int NOT NULL, text text NOT NULL,
  final boolean NOT NULL, confidence real,
  PRIMARY KEY (transcript_id, ordinal)
);

CREATE TABLE meeting_settings (
  organization_id uuid PRIMARY KEY,
  max_retention text NOT NULL DEFAULT 'transcript', external_participants boolean NOT NULL DEFAULT false,
  bot_name text NOT NULL DEFAULT 'Aether-os notes', retention_days int, version int NOT NULL
);

CREATE TABLE meeting_changes (   -- the SSE stream's source, pruned after a day
  id bigserial PRIMARY KEY, meeting_id uuid NOT NULL, kind text NOT NULL, payload jsonb NOT NULL, at timestamptz NOT NULL
);
CREATE INDEX ix_meeting_changes ON meeting_changes (meeting_id, id);
```

Plus Krepis's `outbox`, `inbox`, `rate_limit_windows` and the access-change tables. TypeORM: one entity per table; `transcript_segments` and `meeting_changes` written with `insert` in batches and read with keyset pages, never as relations; `agenda`, `context` and `failure` as `jsonb` typed from the generated contract types; `select: false` on segment text in lists.

## API

`/v1`, UUIDs, problem details, cursors, `If-Match` on changes, `Idempotency-Key` on creation (`api.md`). Built as Ergon's work is: one collection, `/v1/organizations/{o}/meetings`, a meeting's `projectId` deciding whether `meeting:*` in that project or `org:meeting:*` (with `departmentId` or `teamId`) applies.

| Method and path (under `…/meetings`) | |
|---|---|
| `POST` | Create (`Idempotency-Key`): title, purpose, schedule, agenda, context, retention, participants (a council among them), channels (`{ medium: external_call, url }`). |
| `GET` | List: `?projectId=` (else the organization's own), `?status=`, `?from=&to=`; soonest first. Built; `?participant=me` later. |
| `GET /{id}`, `PUT /{id}` | Read; change (`If-Match`; not once ended). |
| `POST /{id}/transitions` | Transitions: `{ action: start \| end \| cancel }` (built as one action endpoint, as Ergon's). |
| `GET /{id}/stream` | SSE. |
| `POST /{id}/participants`, `PUT /{pid}`, `DELETE /{pid}` | Participants, in the meeting's own answer (removing one marks them `removed`; adding them again brings them back). |
| `GET /{id}/attendance` | Joins and leaves. |
| `POST /{id}/channels`, `DELETE /{id}/channels/{cid}` | Add a channel (another call, a text conversation); close one. |
| `POST /{id}/bots` | Send a bot (`202`): channel, purpose, capabilities. |
| `GET /{id}/bots`, `GET /{id}/bots/{bid}`, `POST /{id}/bots/{bid}/leave` | |
| `GET /{id}/recordings`, `GET /{id}/recordings/{rid}`, `GET …/{rid}/download`, `DELETE …/{rid}` | Download redirects to a fresh signed URL. |
| `GET /{id}/transcripts`, `GET /{id}/transcripts/{tid}` | |
| `GET /{id}/transcripts/{tid}/segments?after=&limit=` | Paged by ordinal. |
| `PUT /{id}/transcripts/{tid}/speakers/{key}` | Map a speaker to a participant. |
| `GET …/download` on a transcript | JSON or Markdown (`?format=`). |
| `GET`, `PUT /v1/organizations/{o}/meeting-settings` | The organization's settings (`org:meeting:settings`). |

Codes: `MEETING_INVALID_TRANSITION`, `MEETING_PROVIDER_UNAVAILABLE`, `MEETING_RETENTION_EXCEEDED`, `MEETING_EXTERNAL_NOT_ALLOWED`, `MEETING_PARTICIPANT_INVALID`, `MEETING_CHANNEL_INVALID`, `BOT_ALREADY_ACTIVE`, `SPEAKER_PARTICIPANT_INVALID`.

## Events

**Domain events** are Synaxis's own local events (`@nestjs/event-emitter`), raised by every change, for its own handlers (the SSE stream, the dispatcher, finalizing). **Integration events** are those published through the outbox to `synaxis.events`: fewer, IDs and states only, **never transcript text, names of guests or media links**. AsyncAPI in `contracts/synaxis.asyncapi.yaml`.

| Integration event | Payload | Consumers |
|---|---|---|
| `meeting.created`, `.changed`, `.cancelled` | IDs, owner, schedule, status | Mnemon, Kerykes (later) |
| `meeting.started`, `meeting.ended` | IDs, channels, participant counts | Kairos, Mnemon |
| `meeting.participant-added`, `.participant-removed` (built under the meeting's name) | IDs, kind, role | Mnemon |
| `meeting-settings.changed` (built) | the organization's settings | Mnemon |
| `bot.requested`, `bot.joined`, `bot.failed`, `bot.left` | IDs, provider, reason | Kerykes (failed), Kairos, Mnemon |
| `recording.available`, `.deleted` | IDs, medium, file ID, size | Mnemon |
| `transcript.finalized` | IDs, file ID, the channel's medium, whether a council took part, language, speakers mapped and not | Kairos (the extraction task), Kerykes, Mnemon |

Joins and leaves, live segments and speaker mappings stay domain events (the SSE stream), not integration events: too many, and personal.

Consumed: Polis's (`organization.*`, `project.*`, `person.*`, deletion), Pistis's `user.deleted`, Hephaestus's `session.ended`, Proxenos's `meeting-bot.status-changed`, `meeting-bot.media-ready`, `meeting-bot.participant-changed` (attendance), Agora's `agent.archived` and `council.archived` (nothing changes for pinned meetings; new ones refuse them).

## Build order

1. **Meetings** (**built**, 2026-12-28; Synaxis's shell, registered everywhere: workspace, contracts, Krepis permissions, Pistis client, Faber, compose's database): meetings in a project or the organization, participants (people, guests, agents named but not run), agenda, context, channels of `external_call`, the organization's settings, the transitions, events, SSE. Iris's **Meetings** pages (a project's, and the organization's) and its meeting settings page. Useful alone as a meeting record, and everything after builds on it.
2. **Recall.ai notes** (**built**, 2026-12-28, except Loculus's project files below; the adapter follows Recall's documentation and hasn't met a live account yet) (the first slice's value): Proxenos's Recall.ai connection, platform API and webhooks; Synaxis's bots, dispatcher and `ProxenosRecallBots`; attendance from Recall's participant events; the final transcript and the recordings the settings allow into Loculus (with Loculus's project files for platform services); speakers mapped where certain and by hand; deletion at Recall; `transcript.finalized` in Kairos's catalogue and the "Extract knowledge from a meeting" template (`interaction.md`); Kerykes's bot failures. Iris: send a bot, follow it live, the transcript with speakers, downloads. The template is a starter kit in Archeion's shared catalog, `meeting-knowledge` (an agent and the automation on `synaxis.transcript.finalized` starting it), its agent reading the meeting and its transcript with Hephaestus's meeting tools (`read_meeting`, `read_transcript`: the task's token, `meeting:read`, only the task's project's meetings, speakers named as mapped or marked unconfirmed) and proposing knowledge with a `meeting` reference (Seshat's `KnowledgeReference`; Iris's knowledge item links the meeting). **Not built yet:** Loculus's project files for platform services (recordings and transcripts are the organization's files, read through Synaxis's permissions), and the bot as a participant row (it's on the meeting as `bots`).
3. **Text meetings with agents and councils** (**built**, 2026-12-28 and 2026-12-29, Agent meetings on Hephaestus above): Hephaestus's sessions for meetings (several people, the platform routes, the meeting's brief), `aether_text` channels, the council as a participant with its members read from the session, the final transcript from the session. Iris: the meeting page holds the session's chat. Mostly a change to Hephaestus; Synaxis's part is small because steps 1 and 2 built the meeting around it.
4. **Live transcripts** (in outside calls; **built**, 2026-12-29, the adapter not yet tried against a live Recall account): `live` transcripts in Synaxis, segments batched on the SSE stream, live speaker labels, Iris following them on the meeting page; Recall's real-time transcript as their first source. The volume question (below) is answered here: Recall sends the low-latency transcript **straight to Synaxis** (`SYNAXIS_PUBLIC_URL/v1/recall/realtime/{botId}/?token=`, a per-bot secret compared in constant time), not through Proxenos's database and RabbitMQ, a departure from the split taken for this path only; Proxenos still creates the bot and asks Recall for it (`realtimeTranscriptUrl`). Segments are stored once each (who and when as their key), go on the meeting's stream as `event: segments`, never on RabbitMQ, and the live transcript is deleted once the bot's media is kept (the final transcript replaces it), or after 12 hours. A bot asks for it with the `live_transcript` capability. (Live transcripts and rooms above.)
5. **Rooms** (**built**, 2026-12-29): LiveKit (platform-run, `docker-compose.yml` with `infra/livekit/livekit.yaml`; in Faber's platform, `../faber/CLAUDE.md`), `aether_room` channels (once per meeting, no link, refused without `LIVEKIT_URL`), Synaxis's `RoomProvider` port and `LiveKitRooms` (a room `synaxis-<channelId>` opened when the meeting starts or the channel is added to a live one, a failure refusing the start with `503`, closed when it ends or the channel is removed; join tokens for an hour, `POST …/channels/{id}/join`, only for a person taking part with their own sign-in, `MEETING_NOT_PARTICIPANT` otherwise, the identity `participant:<id>`; attendance from LiveKit's signed webhooks, `POST /v1/livekit/webhook`, the body read as text so its signature can be checked), people joining from Iris (LiveKit's components on the meeting page); **recordings** (`RoomRecorder`, migration `RoomRecordings`): a live room whose meeting keeps audio or video gets one `recordings` row (provider `livekit`, no bot; `ogg` audio or `mp4` with video, the room mixed into one file), started on LiveKit's egress (`startRoomCompositeEgress`, written to the staging bucket at a key Synaxis chose, with egress's own storage settings, so no credentials travel with the request; `docker-compose.yml`'s `livekit-egress`, profile `rooms`, `infra/livekit/egress.yaml`, in LiveKit's network so the media address it gives out works for it too), ended when the room closes; LiveKit's `egress_ended` webhook, or a look every few minutes (`listEgress`), has it read from the staging bucket (`ROOM_RECORDINGS_S3_*`, a signed link) into Loculus as the organization's file, `recording.available`, and the staging copy deleted; failures retried six times with backoff, then `failed` (a room nobody spoke or shared in is aborted by egress: "Nobody spoke or shared anything in the room"); a purge deletes staging copies not collected yet. Tried against LiveKit's egress v1.16.0 in Docker: requests, states and webhooks work; its Chrome got no media connection in the sandbox it was tried in, so a whole recording is still to be seen. The **transcriber**: Echo, segments to Synaxis's live transcript and the room's final transcript from them (Live transcripts and rooms, Built).
6. **Voice agents**: Echo with Pipecat in LiveKit rooms, speaking for an agent participant through the meeting's Hephaestus session (its speech also the agent's segments). Needs Echo's voice pipeline (`interaction.md`, Voice) first.
7. **Later**: calendars (Proxenos's Google and Microsoft connections, or Recall's calendar integration), a bot that speaks in outside calls (Recall's output media with Echo), unattended agent meetings, action items as proposed work in Ergon, transcripts as Seshat documents by a project setting.

## What gets hard at scale

- **Segments.** Hours of live transcripts are millions of rows; `transcript_segments` should be partitioned by month of the transcript's creation, and live segments deleted once the final transcript exists (the final one is a file).
- **Webhook bursts through Proxenos.** Every Recall event goes through Proxenos's database and RabbitMQ; fine for bot status, not for real-time transcripts, which step 4 therefore sends to Synaxis directly, with a per-bot secret.
- **SSE connections.** Each viewer holds one; `LISTEN/NOTIFY` fan-out per instance is cheap, but thousands of viewers of one meeting would want a broadcast layer. Not a near problem.
- **One run at a time in a session.** A text meeting with many people queues them behind each other (`SESSION_BUSY`); fine for a council and a few people, not for a large hybrid meeting.
- **Media sizes.** Video downloads and uploads go through Synaxis; Loculus's single signed `PUT` has a size limit (S3: 5 GB) and needs multipart uploads for long video.
- **Costs outside Pylon.** Recall.ai bot minutes and speech-to-text aren't metered anywhere today, so budgets don't cover meetings.
- **Provider lock-in through data shapes.** Speaker identities and timestamps differ per provider; keeping them in Synaxis's own shapes from the first adapter is what keeps the second one cheap.

## Assumptions

- Recall.ai's bot API, webhooks, media download links and deletion are as their documentation describes; the adapter is the only place that knows.
- An organization connects its own Recall.ai account (its contract with Recall, its costs); a platform-wide account is Open questions.
- LiveKit is self-hosted by whoever deploys Aether-os.
- Meetings are small (at most 200 participants, 5 channels) and last at most 6 hours.

## Open questions

- ~~**Recall.ai's connection:** on Iris's meeting settings page, or with GitHub in Atlas's integrations?~~ Answered (step 2): on Iris's meeting settings page, with everything else about meetings.

- **Speech to text in rooms:** built as one the deployment configures (Echo's `STT_URL`, an OpenAI-compatible API). A per-organization provider and key (OpenBao) like voice's, or keep it the platform's? And per channel or per meeting language (only Synaxis's `null` today: the provider guesses)?
- **Rooms' final transcripts:** the live segments joined up (built), or the kept audio again by batch speech to text when audio is kept (better words, slower, costlier)?
- **Costs:** meter bot minutes and speech in Pylon (a usage kind beside model calls), or leave them to the provider's bill?
- **Who reads recordings:** every reader of the meeting, or only the organizer and admins unless the organization says otherwise?
- **Consent:** is the bot's announcement enough, or must the organizer confirm that participants agreed (some jurisdictions need all parties' consent)?
- **Guests:** keep guests' emails at all, or only display names?
- **Unattended agent meetings:** a Hephaestus task that runs a council's rounds as a service account, or out of scope?
- **Transcripts in Seshat:** proposals only (as designed), or index the transcript as a document of the project too?
- **Org-level meetings with agents:** sessions need a project; is that a real need?
- **Retention:** the organization's `retention_days` beside a project's file retention: which wins?
