<p align="center">
  <img src="assets/logo.webp" width="240" alt="Echo: a laurel-crowned marble head speaking, its voice spreading in rings of sound" />
</p>

<h1 align="center">Echo</h1>

<p align="center"><em>The nymph whose voice remained: talking to agents in Aether-os.</em></p>

Echo will let people talk to agents in [Aether-os](../CLAUDE.md) by voice. It is a [Pipecat](https://pipecat.ai) server in Python, connected to the browser over WebRTC. What a person says goes into the same Hephaestus session as Iris's copilot, and the agent's answer is spoken back.

## What it will do

- **Voice for a session:** Iris asks Echo for a voice connection to a session, with the person's token, and Echo checks Pistis's tokens like every service.
- **One conversation:** each finished sentence becomes a message in the same Hephaestus session (Echo talks to it as an AG-UI client, with a session token from Pistis), and the streamed answer is spoken.
- **Interruptions:** speaking over the agent cancels its current run.
- **Providers per organization:** the speech-to-text and text-to-speech providers are set for each organization, with their keys in OpenBao.
- **The platform's conventions,** although it isn't NestJS: `/v1` paths, problem details, `/health` and `/health/live`, and traces and logs over OTLP.

**Status: a scaffold.** Echo is a FastAPI app with its health endpoints, its settings and tests. It has no WebRTC endpoint, no Pipecat pipeline and no token checks yet. The design is in [`docs/interaction.md`](../docs/interaction.md) (Voice); what comes next is in [`CLAUDE.md`](CLAUDE.md).

## Running it

Echo is managed with [uv](https://docs.astral.sh/uv/). A small `package.json` puts it in the pnpm workspace, so the root's `pnpm start:dev`, `lint`, `format:check` and `test` reach it. Where uv isn't installed, those commands skip Echo with a note.

```bash
uv sync                    # install
uv run echo-server         # serve on port 3017 (or pnpm start:dev here, with reload)
uv run pytest              # tests (or pnpm test)
uv run ruff check . && uv run ruff format --check .
```

Its image is built from this directory: `docker build -t aether-os/echo echo`, run from the root.
