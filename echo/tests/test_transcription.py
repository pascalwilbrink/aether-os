import asyncio
from datetime import UTC, datetime

from echo.transcription import TranscriptionRequest, Transcriptions
from tests.fakes import FakeListener, FakeSink, FakeSpeechToText
from tests.test_utterances import FRAME_MS, frame

ORIGIN = datetime(2026, 12, 29, 10, 0, tzinfo=UTC)


def request(id="t1") -> TranscriptionRequest:
    return TranscriptionRequest(
        id=id,
        organization_id="o1",
        meeting_id="m1",
        channel_id="c1",
        room_url="wss://rooms.test",
        room_name="synaxis-c1",
        room_token="listen",
        origin_at=ORIGIN,
        language="en",
    )


def speak(listener: FakeListener, identity: str, start_ms: int, pattern):
    at = start_ms
    for loud, ms in pattern:
        for _ in range(ms // FRAME_MS):
            at += FRAME_MS
            # Received as the frame ends.
            listener.on_audio(
                identity, "Ada", frame(loud), ORIGIN.timestamp() + at / 1000
            )


async def until(condition, timeout=2.0):
    for _ in range(int(timeout / 0.01)):
        if condition():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("timed out")


def setup(**options):
    listeners: list[FakeListener] = []
    stt, sink = FakeSpeechToText(), FakeSink()

    def make():
        listeners.append(FakeListener())
        return listeners[-1]

    running = Transcriptions(
        make, stt, sink, 2, batch_interval=0.01, heartbeat_interval=0.05, **options
    )
    return running, listeners, stt, sink


async def test_speech_goes_to_synaxis_in_numbered_batches():
    running, listeners, _, sink = setup()
    _, created = await running.start(request())
    assert created
    assert listeners[0].connected == ("wss://rooms.test", "listen")
    # Asked again: the same one.
    assert (await running.start(request()))[1] is False

    speak(listeners[0], "participant:p1", 5_000, [(True, 1000), (False, 800)])
    await until(lambda: any(b.segments for b in sink.batches))
    batch = next(b for b in sink.batches if b.segments)
    [segment] = batch.segments
    assert (segment.identity, segment.name, segment.text) == (
        "participant:p1",
        "Ada",
        "1000 ms of speech",
    )
    assert segment.start_ms == 5_000
    assert segment.end_ms == 6_000
    assert (batch.organization_id, batch.channel_id, batch.language) == (
        "o1",
        "c1",
        "en",
    )
    # Heartbeats in silence, numbered on.
    await until(lambda: len(sink.batches) >= 3)
    assert [b.number for b in sink.batches] == list(range(len(sink.batches)))

    # Stopped mid-sentence: the words so far are sent, then it leaves.
    speak(listeners[0], "participant:p1", 10_000, [(True, 600)])
    await running.stop("t1")
    assert listeners[0].closed
    assert sink.batches[-1].segments[0].text == "600 ms of speech"
    assert running.running == {}


async def test_synaxis_saying_stop_ends_it():
    running, listeners, _, sink = setup()
    sink.active = False
    transcription, _ = await running.start(request())
    await until(lambda: transcription.status == "stopped")
    assert listeners[0].closed
    assert running.running == {}


async def test_a_batch_synaxis_missed_is_sent_again_with_its_number():
    running, listeners, _, sink = setup()
    sink.down = True
    await running.start(request())
    speak(listeners[0], "participant:p1", 0, [(True, 500), (False, 800)])
    await asyncio.sleep(0.1)
    assert sink.batches == []
    sink.down = False
    await until(lambda: sink.batches)
    assert sink.batches[0].number == 0
    assert len(sink.batches[0].segments) == 1
    await running.stop("t1")


async def test_words_speech_to_text_lost_are_a_gap():
    running, listeners, stt, sink = setup()
    stt.fail = True
    await running.start(request())
    speak(listeners[0], "participant:p1", 0, [(True, 500), (False, 800)])
    await until(lambda: stt.calls == 1)
    await running.stop("t1")
    assert all(not b.segments for b in sink.batches)


async def test_the_room_closing_ends_it():
    running, listeners, _, _ = setup()
    transcription, _ = await running.start(request())
    listeners[0].on_closed()
    await until(lambda: transcription.status == "stopped")


async def test_limits_and_failures():
    running, listeners, _, _ = setup(livekit_url="ws://livekit:7880")
    await running.start(request("a"))
    # Echo's own address for LiveKit wins.
    assert listeners[0].connected == ("ws://livekit:7880", "listen")
    await running.start(request("b"))
    try:
        await running.start(request("c"))
        raise AssertionError("not refused")
    except Exception as error:  # noqa: BLE001
        assert "2 rooms" in str(error)
    await running.close()
    assert running.running == {}

    failing = Transcriptions(lambda: FakeListener(fail=True), None, None, 2)  # type: ignore[arg-type]
    try:
        await failing.start(request())
        raise AssertionError("not refused")
    except RuntimeError:
        pass
    assert failing.running == {}
