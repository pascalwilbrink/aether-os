# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Echo

Echo is Aether-os's **voice** service: a [Pipecat](https://pipecat.ai) server in Python for talking to agents over WebRTC, speech in and speech out of the same Hephaestus session as Iris's copilot. Echo is the nymph whose voice remained.

Port **`3017`**. Python (`pyproject.toml`, managed with `uv`). A small `package.json` puts it in the pnpm workspace so the root scripts reach it: `pnpm start:dev`, `pnpm lint`, `pnpm format:check` and `pnpm test` run `uv` through `scripts/uv.sh`, which skips Echo with a note where `uv` isn't installed (and fails in CI, which installs it). It has no `build`.

Status: **the rooms' transcriber built** (2026-12-29); voice not yet. A FastAPI app with `/health/live` and `/health`, its settings (`src/echo/config.py`, read from the process's environment only: `pnpm env:sync` writes `echo/.env` from the root `.env`, with `config/env.schema.json`, which must stay in step with `config.py`; `pnpm start:dev` loads it, `uv run --env-file .env` elsewhere), Pistis token checks, and transcriptions for Synaxis's rooms (below). No WebRTC endpoint for voice, no Pipecat pipeline, and `pipecat-ai` isn't a dependency yet.

Read the root `../CLAUDE.md` first, then `../docs/interaction.md` (Voice): the design is there.

## What's decided (`../docs/interaction.md`)

- Iris asks Echo for a voice connection for a session (`POST /v1/sessions/{sessionId}/voice`, with the person's token); Echo verifies Pistis tokens like every service.
- Each finished utterance becomes a user message in the **same** Hephaestus session (Echo is an AG-UI client, with a session token from Pistis); the streamed answer is spoken.
- Interruptions cancel the current run (AG-UI cancellation).
- Speech-to-text and text-to-speech providers are configured per organization, keys in OpenBao.
- Platform conventions though it isn't NestJS: `/v1` paths, problem details, OTLP traces and logs, `/health` and `/health/live`.

## In meetings (Synaxis: `../docs/synaxis.md`, Live transcripts and rooms)

Synaxis's rooms are built (LiveKit rooms named `synaxis-<channelId>`, identities `participant:<id>`, `../synaxis/CLAUDE.md`, Rooms), and so is Echo's transcriber; an agent's voice in a room is still proposed.

Echo is a worker for Synaxis's rooms (LiveKit, platform-run), never their owner: Synaxis keeps rooms, attendance, recordings and live transcripts (retention, `meeting:read`, its stream, purges); Echo processes audio and keeps nothing.

- **The transcriber** (built): Synaxis asks Echo to transcribe a room (`POST /v1/transcriptions`, `../contracts/echo.openapi.yaml`, Synaxis's own token: the room, a hidden subscribe-only join token, the channel and organization, and `originAt`, the room's start that times count from) and stops it (`DELETE /v1/transcriptions/{id}`, `204` even for one Echo doesn't know). Echo joins with **LiveKit's Python SDK** (`livekit`, `rooms.py`), not Pipecat's transport, which mixes the room into one stream: each participant's track is read apart at 16 kHz, so speakers are the LiveKit identities Synaxis issued. Each speaker's audio is cut into utterances (`utterances.py`: loudness, 700 ms of silence ends one, at most 15 s, under 250 ms dropped; a VAD model can replace it behind the same shape), each turned into text (`speech_to_text.py`), and sent in numbered batches to Synaxis's `…/channels/{c}/live-segments` every 2 s, a heartbeat every 15 s in silence (`synaxis.py`, with Echo's own token: client credentials, `service_tokens.py`). A batch Synaxis didn't take is sent again under its number (Synaxis keeps each segment once). It ends when Synaxis answers `active: false` (the lease moved on, or the transcript is final), when stopped, or when the room closes, after sending what it heard. Synaxis holds a 60-second lease and asks again (a new ID) when it lapses, so a restart loses seconds. Words speech to text couldn't turn into text are a gap, not an error.
  - **Who may call:** platform services' tokens (`sub_type: service`, no organization) with `platform:manage`, whose `sub` is in `ECHO_CALLERS` (default `synaxis`), checked against Pistis's keys (`auth.py`, as Krepis's `TokenVerifier`). Errors are problem details; `503` with `Retry-After` when it can't join, is full (`MAX_TRANSCRIPTIONS`, 20) or has no speech to text.
  - **Speech to text** is the deployment's for now (Open questions in `../docs/synaxis.md`): any OpenAI-compatible `audio/transcriptions` API (`STT_URL` ending in `/v1`, `STT_MODEL`, `STT_API_KEY`: OpenAI's, or a Whisper server such as faster-whisper's run alongside), each utterance sent as WAV. Without `SYNAXIS_URL`, `STT_URL` and `PISTIS_CLIENT_SECRET`, transcriptions are refused. `LIVEKIT_URL` overrides the address Synaxis sends, where Echo reaches LiveKit another way.
  - Tests (`tests/`): the utterance cutter, token checks with a key of their own, transcriptions with fakes for LiveKit, speech to text and Synaxis, and the API. Tried once against a real LiveKit server (v1.9.4 in Docker): Echo joined hidden, read a speaker's track under their identity and sent its segment.
- Synaxis may later ask for a room's final transcript from its kept audio (batch speech to text); today Synaxis joins the live segments up.
- **An agent's voice:** in a room, the voice pipeline above with the meeting's Hephaestus session; what the agent says is sent as its segments too, with no speech to text.

## To do next

1. The Pipecat pipeline (VAD, speech-to-text, the AG-UI client, text-to-speech) behind small interfaces, so providers can change; the transcriber's speech to text and utterances are a start.
2. The session token exchange (Pistis's tokens are verified already, `auth.py`), and a person's token for `POST /v1/sessions/{id}/voice`.
3. Telemetry and JSON logs in the platform's shape (`../docs/engineering.md`, Logging).

```bash
uv sync                          # install
uv run echo-server               # serve on PORT (3017)
uv run pytest                    # tests (or `pnpm test`)
uv run ruff check . && uv run ruff format --check .
```
