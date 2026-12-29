import numpy as np

from echo.utterances import UtteranceDetector

RATE = 16_000
FRAME_MS = 10


def frame(loud: bool) -> bytes:
    samples = np.full(RATE * FRAME_MS // 1000, 3000 if loud else 0, dtype="<i2")
    return samples.tobytes()


def run(detector: UtteranceDetector, pattern: list[tuple[bool, int]]):
    out, at = [], 0
    for loud, ms in pattern:
        for _ in range(ms // FRAME_MS):
            out.extend(detector.feed(frame(loud), at))
            at += FRAME_MS
    return out


def test_an_utterance_ends_after_a_pause():
    detector = UtteranceDetector()
    found = run(detector, [(False, 500), (True, 1000), (False, 800)])
    assert len(found) == 1
    [utterance] = found
    # With the preroll, ending at the last speech.
    assert utterance.start_ms == 300
    assert utterance.end_ms == 1500
    assert len(utterance.pcm) == (1500 - 300) * RATE // 1000 * 2


def test_short_noises_are_dropped():
    detector = UtteranceDetector()
    assert run(detector, [(True, 100), (False, 800)]) == []


def test_long_speech_is_cut_and_flushed():
    detector = UtteranceDetector(max_ms=2000)
    found = run(detector, [(True, 4500)])
    assert [u.end_ms - u.start_ms for u in found] == [2000, 2000]
    rest = detector.flush()
    assert [u.end_ms - u.start_ms for u in rest] == [500]
    assert detector.flush() == []
