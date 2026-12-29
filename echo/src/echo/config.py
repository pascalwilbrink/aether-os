"""Echo's environment, read once at startup (see .env.example and
config/env.schema.json, which must stay in step)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    port: int
    pistis_issuer: str
    # Pistis's keys; `<issuer>/jwks` when unset.
    pistis_jwks_url: str | None
    # Echo's own client at Pistis (`platform:manage`), for Synaxis.
    pistis_client_id: str
    pistis_client_secret: str | None
    # The platform services that may ask Echo for transcriptions (their
    # tokens' `sub`).
    callers: frozenset[str]
    hephaestus_url: str
    synaxis_url: str | None
    # LiveKit as Echo reaches it; else the address Synaxis sends.
    livekit_url: str | None
    # Speech to text: an OpenAI-compatible `audio/transcriptions` API (its
    # base URL, ending in `/v1`), its model and key; without a URL rooms
    # can't be transcribed.
    stt_url: str | None
    stt_model: str
    stt_api_key: str | None
    # How many rooms one instance transcribes at once.
    max_transcriptions: int


def _optional(env: dict[str, str], name: str) -> str | None:
    value = env.get(name, "").strip()
    return value or None


def load_settings(env: dict[str, str] | None = None) -> Settings:
    env = dict(os.environ) if env is None else env
    return Settings(
        port=int(env.get("PORT", "3017")),
        pistis_issuer=env.get("PISTIS_ISSUER", "http://localhost:3003/oidc"),
        pistis_jwks_url=_optional(env, "PISTIS_JWKS_URL"),
        pistis_client_id=env.get("PISTIS_CLIENT_ID", "echo"),
        pistis_client_secret=_optional(env, "PISTIS_CLIENT_SECRET"),
        callers=frozenset(
            caller.strip()
            for caller in env.get("ECHO_CALLERS", "synaxis").split(",")
            if caller.strip()
        ),
        hephaestus_url=env.get("HEPHAESTUS_URL", "http://localhost:3002"),
        synaxis_url=_optional(env, "SYNAXIS_URL"),
        livekit_url=_optional(env, "LIVEKIT_URL"),
        stt_url=_optional(env, "STT_URL"),
        stt_model=env.get("STT_MODEL", "whisper-1"),
        stt_api_key=_optional(env, "STT_API_KEY"),
        max_transcriptions=int(env.get("MAX_TRANSCRIPTIONS", "20")),
    )
