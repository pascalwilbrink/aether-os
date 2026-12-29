"""Echo's HTTP server (../../contracts/echo.openapi.yaml): `/health/live` and
`/health`, as every Aether-os service serves them
(../../docs/engineering.md, Health checks), and rooms' transcriptions for
Synaxis (../../docs/synaxis.md, Live transcripts and rooms). Errors are
problem details (../../docs/api.md). The voice pipeline comes later
(CLAUDE.md)."""

import logging
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

import uvicorn
from fastapi import FastAPI, Header, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException

from echo.auth import Forbidden, TokenVerifier, Unauthorized
from echo.config import Settings, load_settings
from echo.rooms import LiveKitRoomListener
from echo.service_tokens import ServiceTokens
from echo.speech_to_text import OpenAiSpeechToText
from echo.synaxis import SynaxisSegments
from echo.transcription import (
    TranscriptionRequest as Request_,
)
from echo.transcription import (
    Transcriptions,
    TranscriptionsFull,
)

logger = logging.getLogger("echo")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Room(_Strict):
    url: str = Field(min_length=1)
    name: str = Field(min_length=1)
    token: str = Field(min_length=1)


class TranscriptionRequest(_Strict):
    transcriptionId: UUID
    organizationId: UUID
    meetingId: UUID
    channelId: UUID
    room: Room
    originAt: datetime
    language: str | None = Field(default=None, max_length=35)


class Transcription(BaseModel):
    id: UUID
    channelId: UUID
    status: Literal["starting", "running"]


def problem(status: int, code: str, detail: str) -> JSONResponse:
    titles = {
        400: "Bad Request",
        401: "Unauthorized",
        403: "Forbidden",
        404: "Not Found",
        503: "Service Unavailable",
    }
    return JSONResponse(
        status_code=status,
        media_type="application/problem+json",
        content={
            "type": "about:blank",
            "title": titles.get(status, "Error"),
            "status": status,
            "code": code,
            "detail": detail,
        },
        headers={"retry-after": "5"} if status == 503 else None,
    )


def transcriptions_from(settings: Settings) -> Transcriptions | None:
    """Rooms are transcribed with Synaxis, speech to text and Echo's client."""
    if not (
        settings.synaxis_url and settings.stt_url and settings.pistis_client_secret
    ):
        return None
    tokens = ServiceTokens(
        settings.pistis_issuer,
        settings.pistis_client_id,
        settings.pistis_client_secret,
        "platform:manage",
    )
    return Transcriptions(
        LiveKitRoomListener,
        OpenAiSpeechToText(settings.stt_url, settings.stt_model, settings.stt_api_key),
        SynaxisSegments(settings.synaxis_url, tokens),
        settings.max_transcriptions,
        livekit_url=settings.livekit_url,
    )


def create_app(
    settings: Settings | None = None,
    verifier: TokenVerifier | None = None,
    transcriptions: Transcriptions | None = None,
) -> FastAPI:
    settings = settings or load_settings()
    verifier = verifier or TokenVerifier(
        settings.pistis_issuer, settings.callers, settings.pistis_jwks_url
    )
    if transcriptions is None:
        transcriptions = transcriptions_from(settings)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        if transcriptions:
            await transcriptions.close()

    app = FastAPI(title="Echo", version="0.1.0", lifespan=lifespan)

    @app.exception_handler(Unauthorized)
    async def unauthorized(_r: Request, error: Unauthorized) -> JSONResponse:
        return problem(401, "UNAUTHORIZED", str(error))

    @app.exception_handler(Forbidden)
    async def forbidden(_r: Request, error: Forbidden) -> JSONResponse:
        return problem(403, "FORBIDDEN", str(error))

    @app.exception_handler(RequestValidationError)
    async def invalid(_r: Request, error: RequestValidationError) -> JSONResponse:
        return problem(400, "VALIDATION_FAILED", str(error.errors()[:5]))

    @app.exception_handler(HTTPException)
    async def http_error(_r: Request, error: HTTPException) -> JSONResponse:
        return problem(error.status_code, "HTTP_ERROR", str(error.detail))

    # The same shape as Krepis's HealthModule (../../krepis), which Uptime
    # Kuma and the images' healthchecks read.
    @app.get("/health/live")
    def live() -> dict[str, str]:
        return {"status": "ok", "service": "echo"}

    @app.get("/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "service": "echo",
            "checks": {},
            "transcriptions": len(transcriptions.running) if transcriptions else None,
        }

    @app.post("/v1/transcriptions", response_model=Transcription)
    async def start(
        body: TranscriptionRequest,
        response: Response,
        authorization: Annotated[str | None, Header()] = None,
    ):
        verifier.require(authorization, "platform:manage")
        if transcriptions is None:
            return problem(
                503,
                "UNAVAILABLE",
                "Rooms aren't transcribed here (SYNAXIS_URL, STT_URL and "
                "PISTIS_CLIENT_SECRET are needed)",
            )
        try:
            running, created = await transcriptions.start(
                Request_(
                    id=str(body.transcriptionId),
                    organization_id=str(body.organizationId),
                    meeting_id=str(body.meetingId),
                    channel_id=str(body.channelId),
                    room_url=body.room.url,
                    room_name=body.room.name,
                    room_token=body.room.token,
                    origin_at=body.originAt,
                    language=body.language,
                )
            )
        except TranscriptionsFull as error:
            return problem(503, "UNAVAILABLE", str(error))
        except Exception as error:  # noqa: BLE001 (joining the room failed)
            logger.warning("Joining room %s: %s", body.room.name, error)
            return problem(503, "UNAVAILABLE", f"Couldn't join the room: {error}")
        response.status_code = 202 if created else 200
        return Transcription(
            id=body.transcriptionId,
            channelId=body.channelId,
            status="starting" if running.status == "starting" else "running",
        )

    @app.delete("/v1/transcriptions/{transcription_id}", status_code=204)
    async def stop(
        transcription_id: UUID,
        authorization: Annotated[str | None, Header()] = None,
    ) -> Response:
        verifier.require(authorization, "platform:manage")
        if transcriptions:
            await transcriptions.stop(str(transcription_id))
        return Response(status_code=204)

    return app


def run() -> None:
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(create_app(), host="0.0.0.0", port=load_settings().port)


if __name__ == "__main__":
    run()
