"""A room's transcription (../../../docs/synaxis.md, Live transcripts and
rooms): Echo listens to each participant, cuts their speech into utterances,
turns each into text and sends the segments to Synaxis in numbered batches
(a heartbeat in silence). It keeps nothing: it ends when Synaxis says so
(`active: false`), when stopped, or when the room closes, after sending what
it heard."""

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime

from echo.rooms import SAMPLE_RATE, RoomListener
from echo.speech_to_text import SpeechToText, SpeechToTextError
from echo.synaxis import Batch, Segment, SegmentSink, SinkUnavailable
from echo.utterances import Utterance, UtteranceDetector

logger = logging.getLogger("echo.transcription")

MAX_BATCH = 200


@dataclass(frozen=True)
class TranscriptionRequest:
    id: str
    organization_id: str
    meeting_id: str
    channel_id: str
    room_url: str
    room_name: str
    room_token: str
    origin_at: datetime
    language: str | None


class Transcription:
    def __init__(
        self,
        request: TranscriptionRequest,
        listener: RoomListener,
        stt: SpeechToText,
        sink: SegmentSink,
        *,
        batch_interval: float = 2.0,
        heartbeat_interval: float = 15.0,
        clock: Callable[[], float] = time.time,
        on_done: Callable[["Transcription"], None] | None = None,
    ) -> None:
        self.request = request
        self.listener = listener
        self.stt = stt
        self.sink = sink
        self.batch_interval = batch_interval
        self.heartbeat_interval = heartbeat_interval
        self.clock = clock
        self.on_done = on_done
        self.status = "starting"
        self.detectors: dict[str, UtteranceDetector] = {}
        self.names: dict[str, str] = {}
        self.pending: list[Segment] = []
        self.batch_number = 0
        self.stopping = asyncio.Event()
        self.inflight: set[asyncio.Task[None]] = set()
        self.task: asyncio.Task[None] | None = None
        self.origin = request.origin_at.timestamp()

    async def start(self) -> None:
        """Joins the room (raises when it can't) and starts sending."""
        await self.listener.connect(
            self.request.room_url,
            self.request.room_token,
            self.on_audio,
            self.on_track_ended,
            self.stop,
        )
        self.status = "running"
        self.task = asyncio.create_task(self._run())

    def stop(self) -> None:
        self.stopping.set()

    async def wait(self) -> None:
        if self.task:
            await asyncio.shield(self.task)

    def on_audio(
        self, identity: str, name: str, pcm: bytes, received_at: float
    ) -> None:
        detector = self.detectors.setdefault(
            identity, UtteranceDetector(sample_rate=SAMPLE_RATE)
        )
        self.names[identity] = name
        duration_ms = len(pcm) // 2 * 1000 // SAMPLE_RATE
        at_ms = max(0, round((received_at - self.origin) * 1000) - duration_ms)
        for utterance in detector.feed(pcm, at_ms):
            self._transcribe(identity, utterance)

    def on_track_ended(self, identity: str) -> None:
        detector = self.detectors.pop(identity, None)
        if detector:
            for utterance in detector.flush():
                self._transcribe(identity, utterance)

    def _transcribe(self, identity: str, utterance: Utterance) -> None:
        task = asyncio.create_task(self._text_of(identity, utterance))
        self.inflight.add(task)
        task.add_done_callback(self.inflight.discard)

    async def _text_of(self, identity: str, utterance: Utterance) -> None:
        try:
            text = await self.stt.transcribe(
                utterance.pcm, SAMPLE_RATE, self.request.language
            )
        except SpeechToTextError as error:
            # Lost words, not a lost meeting: the gap shows in the transcript.
            logger.warning("Transcription %s: %s", self.request.id, error)
            return
        if text:
            self.pending.append(
                Segment(
                    identity=identity,
                    name=self.names.get(identity),
                    start_ms=utterance.start_ms,
                    end_ms=utterance.end_ms,
                    text=text,
                )
            )

    async def _run(self) -> None:
        last_sent = self.clock()
        try:
            while not self.stopping.is_set():
                try:
                    await asyncio.wait_for(
                        self.stopping.wait(), timeout=self.batch_interval
                    )
                except TimeoutError:
                    pass
                if self.stopping.is_set():
                    break
                due = self.clock() - last_sent >= self.heartbeat_interval
                if self.pending or due:
                    if not await self._send():
                        break
                    last_sent = self.clock()
        finally:
            await self._finish()

    async def _finish(self) -> None:
        self.status = "stopping"
        try:
            await self.listener.close()
        except Exception as error:  # noqa: BLE001 (leaving is best effort)
            logger.warning("Leaving room %s: %s", self.request.room_name, error)
        for identity in list(self.detectors):
            self.on_track_ended(identity)
        if self.inflight:
            await asyncio.gather(*self.inflight, return_exceptions=True)
        # The last words: a few tries, then they're lost.
        for _ in range(3):
            if not self.pending:
                break
            try:
                await self._send()
            except Exception as error:  # noqa: BLE001
                logger.warning(
                    "Transcription %s's last batch: %s", self.request.id, error
                )
                break
        self.status = "stopped"
        if self.on_done:
            self.on_done(self)

    async def _send(self) -> bool:
        """Sends what's pending (or a heartbeat); whether to go on.

        A batch Synaxis didn't take is sent again under the same number,
        with whatever came since after it: Synaxis keeps each segment once
        by its place in the batch, so the order of what's pending never
        changes."""
        segments = self.pending[:MAX_BATCH]
        batch = Batch(
            transcription_id=self.request.id,
            organization_id=self.request.organization_id,
            meeting_id=self.request.meeting_id,
            channel_id=self.request.channel_id,
            number=self.batch_number,
            language=self.request.language,
            segments=segments,
        )
        try:
            active = await self.sink.send(batch)
        except SinkUnavailable as error:
            logger.warning("Transcription %s: %s", self.request.id, error)
            if self.stopping.is_set():
                raise
            return True
        del self.pending[: len(segments)]
        self.batch_number += 1
        if not active:
            self.stopping.set()
        return active


class TranscriptionsFull(Exception):
    """This instance transcribes as many rooms as it may."""


class Transcriptions:
    """The transcriptions running on this instance, by ID."""

    def __init__(
        self,
        make_listener: Callable[[], RoomListener],
        stt: SpeechToText,
        sink: SegmentSink,
        max_count: int,
        livekit_url: str | None = None,
        **options: float,
    ) -> None:
        self.make_listener = make_listener
        self.stt = stt
        self.sink = sink
        self.max_count = max_count
        self.livekit_url = livekit_url
        self.options = options
        self.running: dict[str, Transcription] = {}

    async def start(self, request: TranscriptionRequest) -> tuple[Transcription, bool]:
        existing = self.running.get(request.id)
        if existing:
            return existing, False
        if len(self.running) >= self.max_count:
            raise TranscriptionsFull(f"{self.max_count} rooms are being transcribed")
        if self.livekit_url:
            request = TranscriptionRequest(
                **{**request.__dict__, "room_url": self.livekit_url}
            )
        transcription = Transcription(
            request,
            self.make_listener(),
            self.stt,
            self.sink,
            on_done=lambda done: self.running.pop(done.request.id, None),
            **self.options,  # type: ignore[arg-type]
        )
        self.running[request.id] = transcription
        try:
            await transcription.start()
        except BaseException:
            self.running.pop(request.id, None)
            raise
        return transcription, True

    async def stop(self, transcription_id: str) -> None:
        transcription = self.running.get(transcription_id)
        if transcription:
            transcription.stop()
            await transcription.wait()

    async def close(self) -> None:
        for transcription in list(self.running.values()):
            transcription.stop()
        await asyncio.gather(
            *(t.wait() for t in list(self.running.values())), return_exceptions=True
        )
