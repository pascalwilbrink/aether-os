"""Listening to a room: each participant's audio, by the identity Synaxis
gave them, so speakers are certain. LiveKit's Python SDK directly rather than
Pipecat's LiveKit transport, which mixes the room into one stream: the
transcriber needs each person's track apart (and publishes nothing)."""

import asyncio
import logging
import time
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable

from livekit import rtc

logger = logging.getLogger("echo.rooms")

SAMPLE_RATE = 16_000

# A participant's audio: identity, name, 16-bit mono PCM at SAMPLE_RATE,
# and when it was received (seconds since the epoch).
OnAudio = Callable[[str, str, bytes, float], None]
# A participant's track ended (they left or stopped their microphone).
OnTrackEnded = Callable[[str], None]
OnClosed = Callable[[], Awaitable[None] | None]


class RoomListener(ABC):
    @abstractmethod
    async def connect(
        self,
        url: str,
        token: str,
        on_audio: OnAudio,
        on_track_ended: OnTrackEnded,
        on_closed: OnClosed,
    ) -> None: ...

    @abstractmethod
    async def close(self) -> None: ...


class LiveKitRoomListener(RoomListener):
    def __init__(self) -> None:
        self.room = rtc.Room()
        self.readers: set[asyncio.Task[None]] = set()

    async def connect(
        self,
        url: str,
        token: str,
        on_audio: OnAudio,
        on_track_ended: OnTrackEnded,
        on_closed: OnClosed,
    ) -> None:
        async def read(track: rtc.Track, participant: rtc.RemoteParticipant) -> None:
            stream = rtc.AudioStream(track, sample_rate=SAMPLE_RATE, num_channels=1)
            try:
                async for event in stream:
                    on_audio(
                        participant.identity,
                        participant.name or participant.identity,
                        bytes(event.frame.data),
                        time.time(),
                    )
            finally:
                await stream.aclose()
                on_track_ended(participant.identity)

        @self.room.on("track_subscribed")
        def subscribed(
            track: rtc.Track,
            _publication: rtc.RemoteTrackPublication,
            participant: rtc.RemoteParticipant,
        ) -> None:
            if track.kind != rtc.TrackKind.KIND_AUDIO:
                return
            if participant.identity.startswith("transcriber:"):
                return
            task = asyncio.create_task(read(track, participant))
            self.readers.add(task)
            task.add_done_callback(self.readers.discard)

        @self.room.on("disconnected")
        def disconnected(*_args: object) -> None:
            result = on_closed()
            if asyncio.iscoroutine(result):
                asyncio.ensure_future(result)

        await self.room.connect(url, token, rtc.RoomOptions(auto_subscribe=True))
        logger.info("Listening to room %s", self.room.name)

    async def close(self) -> None:
        await self.room.disconnect()
        for task in list(self.readers):
            task.cancel()
        await asyncio.gather(*self.readers, return_exceptions=True)
