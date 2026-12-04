"""Echo's environment, read once at startup (see .env.example)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    port: int
    pistis_issuer: str
    hephaestus_url: str


def load_settings(env: dict[str, str] | None = None) -> Settings:
    env = dict(os.environ) if env is None else env
    return Settings(
        port=int(env.get("PORT", "3017")),
        pistis_issuer=env.get("PISTIS_ISSUER", "http://localhost:3003/oidc"),
        hephaestus_url=env.get("HEPHAESTUS_URL", "http://localhost:3002"),
    )
