# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Echo

Echo is Aether-os's **voice** service: a [Pipecat](https://pipecat.ai) server in Python for talking to agents over WebRTC, speech in and speech out of the same Hephaestus session as Iris's copilot. Echo is the nymph whose voice remained.

Port **`3017`**. Python (`pyproject.toml`, managed with `uv`). A small `package.json` puts it in the pnpm workspace so the root scripts reach it: `pnpm start:dev`, `pnpm lint`, `pnpm format:check` and `pnpm test` run `uv` through `scripts/uv.sh`, which skips Echo with a note where `uv` isn't installed (and fails in CI, which installs it). It has no `build`.

Status: **scaffold.** A FastAPI app with `/health/live` and `/health`, its settings (`src/echo/config.py`, read from the process's environment only: `pnpm env:sync` writes `echo/.env` from the root `.env`, with `config/env.schema.json`, but nothing loads it yet) and tests. No WebRTC endpoint, no Pipecat pipeline, no token checks yet, and `pipecat-ai` isn't a dependency yet.

Read the root `../CLAUDE.md` first, then `../docs/interaction.md` (Voice): the design is there.

## What's decided (`../docs/interaction.md`)

- Iris asks Echo for a voice connection for a session (`POST /v1/sessions/{sessionId}/voice`, with the person's token); Echo verifies Pistis tokens like every service.
- Each finished utterance becomes a user message in the **same** Hephaestus session (Echo is an AG-UI client, with a session token from Pistis); the streamed answer is spoken.
- Interruptions cancel the current run (AG-UI cancellation).
- Speech-to-text and text-to-speech providers are configured per organization, keys in OpenBao.
- Platform conventions though it isn't NestJS: `/v1` paths, problem details, OTLP traces and logs, `/health` and `/health/live`.

## In meetings (Synaxis, proposed: `../docs/synaxis.md`, Live transcripts and rooms)

Synaxis's rooms are built (2026-12-29: LiveKit rooms named `synaxis-<channelId>`, identities `participant:<id>`, `../synaxis/CLAUDE.md`, Rooms); Echo's part below is still proposed.

Echo is a worker for Synaxis's rooms (LiveKit, platform-run), never their owner: Synaxis keeps rooms, attendance, recordings and live transcripts (retention, `meeting:read`, its stream, purges); Echo processes audio and keeps nothing.

- **The transcriber:** Synaxis asks Echo to transcribe a room (`POST /v1/transcriptions`, Synaxis's own token: the room, a subscribe-only join token, the channel and organization). Echo joins with Pipecat's LiveKit transport, runs speech to text per participant track (LiveKit identities Synaxis issued, so speakers are certain) and posts numbered batches of segments to Synaxis's `…/channels/{c}/live-segments` with its own token. Synaxis holds a lease and asks again when it lapses, so a restart loses seconds. Synaxis may also ask for a room's final transcript from its kept audio (batch speech to text).
- **An agent's voice:** in a room, the voice pipeline above with the meeting's Hephaestus session; what the agent says is sent as its segments too, with no speech to text.

## To do next

1. The Pipecat pipeline (VAD, speech-to-text, the AG-UI client, text-to-speech) behind small interfaces, so providers can change.
2. Token verification (Pistis's JWKS) and the session token exchange.
3. Telemetry and JSON logs in the platform's shape (`../docs/engineering.md`, Logging).

```bash
uv sync                          # install
uv run echo-server               # serve on PORT (3017)
uv run pytest                    # tests (or `pnpm test`)
uv run ruff check . && uv run ruff format --check .
```
