"""Speech to text behind one small interface, so providers can change
(CLAUDE.md). First, any OpenAI-compatible `audio/transcriptions` API: OpenAI's
own, or a Whisper server run alongside (faster-whisper's and others serve the
same API). Set per deployment for now; per organization (keys in OpenBao) is
the design's later step (../../../docs/synaxis.md, Open questions)."""

import io
import wave
from abc import ABC, abstractmethod

import httpx


class SpeechToTextError(Exception):
    """The provider refused or didn't answer."""


class SpeechToText(ABC):
    @abstractmethod
    async def transcribe(
        self, pcm: bytes, sample_rate: int, language: str | None
    ) -> str:
        """The text of one utterance (16-bit mono PCM); empty for none."""


def wav_of(pcm: bytes, sample_rate: int) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(sample_rate)
        file.writeframes(pcm)
    return buffer.getvalue()


class OpenAiSpeechToText(SpeechToText):
    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str | None = None,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self.url = f"{base_url.rstrip('/')}/audio/transcriptions"
        self.model = model
        self.headers = {"authorization": f"Bearer {api_key}"} if api_key else {}
        self.http = http or httpx.AsyncClient(timeout=60)

    async def transcribe(
        self, pcm: bytes, sample_rate: int, language: str | None
    ) -> str:
        data = {"model": self.model, "response_format": "json"}
        if language:
            data["language"] = language.split("-")[0]
        try:
            response = await self.http.post(
                self.url,
                headers=self.headers,
                data=data,
                files={
                    "file": ("utterance.wav", wav_of(pcm, sample_rate), "audio/wav")
                },
            )
        except httpx.HTTPError as error:
            raise SpeechToTextError(f"Speech to text didn't answer: {error}") from error
        if response.status_code >= 400:
            raise SpeechToTextError(f"Speech to text answered {response.status_code}")
        return str(response.json().get("text", "")).strip()
