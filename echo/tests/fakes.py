"""In-memory stand-ins for LiveKit, speech to text and Synaxis."""

import json
import time

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

from echo.rooms import RoomListener
from echo.speech_to_text import SpeechToText, SpeechToTextError
from echo.synaxis import Batch, SegmentSink, SinkUnavailable

ISSUER = "https://pistis.test/oidc"


class FakeListener(RoomListener):
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.connected: tuple[str, str] | None = None
        self.closed = False

    async def connect(self, url, token, on_audio, on_track_ended, on_closed):
        if self.fail:
            raise RuntimeError("LiveKit is down")
        self.connected = (url, token)
        self.on_audio = on_audio
        self.on_track_ended = on_track_ended
        self.on_closed = on_closed

    async def close(self) -> None:
        self.closed = True


class FakeSpeechToText(SpeechToText):
    """Says how long each utterance was; `fail` refuses."""

    def __init__(self) -> None:
        self.fail = False
        self.calls = 0

    async def transcribe(self, pcm, sample_rate, language):
        self.calls += 1
        if self.fail:
            raise SpeechToTextError("down")
        return f"{len(pcm) // 2 * 1000 // sample_rate} ms of speech"


class FakeSink(SegmentSink):
    def __init__(self) -> None:
        self.batches: list[Batch] = []
        self.active = True
        self.down = False

    async def send(self, batch: Batch) -> bool:
        if self.down:
            raise SinkUnavailable("Synaxis is down")
        self.batches.append(batch)
        return self.active


class Keys:
    """An ES256 key, its JWKS, and Pistis-shaped tokens signed with it."""

    def __init__(self) -> None:
        self.private = ec.generate_private_key(ec.SECP256R1())
        public = json.loads(
            jwt.algorithms.ECAlgorithm.to_jwk(self.private.public_key())
        )
        self.jwks = {"keys": [{**public, "kid": "k1", "alg": "ES256", "use": "sig"}]}

    def token(self, sub="synaxis", scope="platform:manage", typ="at+jwt", **claims):
        now = int(time.time())
        payload = {
            "iss": ISSUER,
            "aud": "aether-os",
            "sub": sub,
            "sub_type": "service",
            "scope": scope,
            "iat": now,
            "exp": now + 300,
            **claims,
        }
        return jwt.encode(
            payload, self.private, algorithm="ES256", headers={"typ": typ, "kid": "k1"}
        )
