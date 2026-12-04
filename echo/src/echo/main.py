"""Echo's HTTP server. A scaffold: `/health/live` and `/health`, as every
Aether-os service serves them (../../docs/engineering.md, Health checks).
The WebRTC endpoint and the Pipecat pipeline come later (CLAUDE.md)."""

import uvicorn
from fastapi import FastAPI

from echo.config import load_settings


def create_app() -> FastAPI:
    app = FastAPI(title="Echo", version="0.0.1")

    # The same shape as Krepis's HealthModule (../../krepis), which Uptime
    # Kuma and the images' healthchecks read.
    @app.get("/health/live")
    def live() -> dict[str, str]:
        return {"status": "ok", "service": "echo"}

    @app.get("/health")
    def health() -> dict[str, object]:
        # Nothing to check yet: Hephaestus and Pistis join when Echo calls them.
        return {"status": "ok", "service": "echo", "checks": {}}

    return app


app = create_app()


def run() -> None:
    uvicorn.run(app, host="0.0.0.0", port=load_settings().port)


if __name__ == "__main__":
    run()
