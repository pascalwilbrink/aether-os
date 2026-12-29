"""Where a transcription's segments go: Synaxis's `postRoomLiveSegments`
(../../../contracts/synaxis.openapi.yaml), with Echo's own token."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

import httpx

from echo.service_tokens import ServiceTokenError, ServiceTokens


@dataclass(frozen=True)
class Segment:
    identity: str
    name: str | None
    start_ms: int
    end_ms: int
    text: str


@dataclass(frozen=True)
class Batch:
    transcription_id: str
    organization_id: str
    meeting_id: str
    channel_id: str
    number: int
    language: str | None
    segments: list[Segment]


class SinkUnavailable(Exception):
    """Synaxis didn't take the batch: send it again later."""


class SegmentSink(ABC):
    @abstractmethod
    async def send(self, batch: Batch) -> bool:
        """Sends a batch; whether to go on (Synaxis's `active`)."""


class SynaxisSegments(SegmentSink):
    def __init__(
        self,
        base_url: str,
        tokens: ServiceTokens,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.tokens = tokens
        self.http = http or httpx.AsyncClient(timeout=10)

    async def send(self, batch: Batch) -> bool:
        url = (
            f"{self.base_url}/v1/organizations/{batch.organization_id}"
            f"/meetings/{batch.meeting_id}/channels/{batch.channel_id}/live-segments"
        )
        body = {
            "transcriptionId": batch.transcription_id,
            "batch": batch.number,
            "language": batch.language,
            "segments": [
                {
                    "identity": segment.identity,
                    **({"name": segment.name[:200]} if segment.name else {}),
                    "startMs": segment.start_ms,
                    "endMs": segment.end_ms,
                    "text": segment.text[:20_000],
                }
                for segment in batch.segments
            ],
        }
        for attempt in range(2):
            try:
                token = await self.tokens.token()
                response = await self.http.post(
                    url, json=body, headers={"authorization": f"Bearer {token}"}
                )
            except (httpx.HTTPError, ServiceTokenError) as error:
                raise SinkUnavailable(str(error)) from error
            if response.status_code == 401 and attempt == 0:
                self.tokens.invalidate()
                continue
            if response.status_code == 404:
                # The channel is gone (removed, or its meeting deleted).
                return False
            if response.status_code >= 400:
                raise SinkUnavailable(f"Synaxis answered {response.status_code}")
            return bool(response.json().get("active", False))
        raise SinkUnavailable("Synaxis refused Echo's token")
