"""Cutting one speaker's audio into utterances: speech by loudness, an
utterance ending after a pause or at a maximum length. A first form: a VAD
model (Silero, Pipecat's) can replace `is_speech` behind the same shape."""

from dataclasses import dataclass, field

import numpy as np


@dataclass(frozen=True)
class Utterance:
    start_ms: int
    end_ms: int
    # 16-bit little-endian mono PCM at the detector's sample rate.
    pcm: bytes


@dataclass
class UtteranceDetector:
    sample_rate: int = 16_000
    # RMS of 16-bit samples at or above which a frame is speech (about
    # -36 dBFS).
    threshold: float = 500.0
    # A pause this long ends an utterance.
    silence_ms: int = 700
    # Speech shorter than this is dropped (a cough, a click).
    min_speech_ms: int = 250
    # An utterance is cut at this length, so long monologues still flow.
    max_ms: int = 15_000
    # Audio kept from before the first speech frame.
    preroll_ms: int = 200

    _frames: list[bytes] = field(default_factory=list, init=False)
    _start_ms: int | None = field(default=None, init=False)
    _last_voice_ms: int = field(default=0, init=False)
    _voiced_ms: int = field(default=0, init=False)
    _preroll: list[tuple[int, bytes]] = field(default_factory=list, init=False)

    def is_speech(self, pcm: bytes) -> bool:
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float64)
        if samples.size == 0:
            return False
        return float(np.sqrt(np.mean(samples * samples))) >= self.threshold

    def feed(self, pcm: bytes, at_ms: int) -> list[Utterance]:
        """One frame starting at `at_ms`; the utterances it ended."""
        duration = len(pcm) // 2 * 1000 // self.sample_rate
        end_ms = at_ms + duration
        speech = self.is_speech(pcm)
        done: list[Utterance] = []
        if self._start_ms is None:
            if not speech:
                self._preroll.append((at_ms, pcm))
                while self._preroll and self._preroll[0][0] < at_ms - self.preroll_ms:
                    self._preroll.pop(0)
                return done
            kept = [
                (start, frame)
                for start, frame in self._preroll
                if start >= at_ms - self.preroll_ms
            ]
            self._start_ms = kept[0][0] if kept else at_ms
            self._frames = [frame for _, frame in kept]
            self._preroll = []
            self._voiced_ms = 0
        self._frames.append(pcm)
        if speech:
            self._last_voice_ms = end_ms
            self._voiced_ms += duration
        if end_ms - self._last_voice_ms >= self.silence_ms:
            done.extend(self._emit(trim_to=self._last_voice_ms))
        elif end_ms - self._start_ms >= self.max_ms:
            done.extend(self._emit(trim_to=end_ms))
        return done

    def flush(self) -> list[Utterance]:
        """What's left, when the speaker leaves or the room closes."""
        if self._start_ms is None:
            return []
        return self._emit(trim_to=self._last_voice_ms)

    def _emit(self, trim_to: int) -> list[Utterance]:
        start = self._start_ms
        assert start is not None
        pcm = b"".join(self._frames)
        keep = max(0, (trim_to - start) * self.sample_rate // 1000) * 2
        voiced = self._voiced_ms
        self._frames = []
        self._start_ms = None
        self._voiced_ms = 0
        if voiced < self.min_speech_ms:
            return []
        return [Utterance(start_ms=start, end_ms=trim_to, pcm=pcm[:keep])]
