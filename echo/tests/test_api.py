from fastapi.testclient import TestClient

from echo.auth import TokenVerifier
from echo.config import load_settings
from echo.main import create_app
from echo.transcription import Transcriptions
from tests.fakes import ISSUER, FakeListener, FakeSink, FakeSpeechToText, Keys

keys = Keys()
BODY = {
    "transcriptionId": "018f0000-0000-7000-8000-000000000001",
    "organizationId": "018f0000-0000-7000-8000-000000000002",
    "meetingId": "018f0000-0000-7000-8000-000000000003",
    "channelId": "018f0000-0000-7000-8000-000000000004",
    "room": {"url": "wss://rooms.test", "name": "synaxis-c", "token": "t"},
    "originAt": "2026-12-29T10:00:00Z",
    "language": None,
}


def client(transcriptions=None):
    verifier = TokenVerifier(ISSUER, frozenset({"synaxis"}), jwks=keys.jwks)
    return TestClient(
        create_app(load_settings({}), verifier, transcriptions),
        raise_server_exceptions=True,
    )


def auth(**claims):
    return {"authorization": f"Bearer {keys.token(**claims)}"}


def test_transcriptions_start_once_and_stop():
    listeners = []

    def make():
        listeners.append(FakeListener())
        return listeners[-1]

    running = Transcriptions(make, FakeSpeechToText(), FakeSink(), 5)
    with client(running) as api:
        first = api.post("/v1/transcriptions", json=BODY, headers=auth())
        assert first.status_code == 202
        assert first.json() == {
            "id": BODY["transcriptionId"],
            "channelId": BODY["channelId"],
            "status": "running",
        }
        assert (
            api.post("/v1/transcriptions", json=BODY, headers=auth()).status_code == 200
        )
        assert len(listeners) == 1
        gone = api.delete(
            f"/v1/transcriptions/{BODY['transcriptionId']}", headers=auth()
        )
        assert gone.status_code == 204
        assert listeners[0].closed
        # Unknown: a 204 too.
        assert (
            api.delete(
                f"/v1/transcriptions/{BODY['channelId']}", headers=auth()
            ).status_code
            == 204
        )


def test_refusals_are_problem_details():
    with client(Transcriptions(FakeListener, FakeSpeechToText(), FakeSink(), 5)) as api:
        no_token = api.post("/v1/transcriptions", json=BODY)
        assert no_token.status_code == 401
        assert no_token.headers["content-type"] == "application/problem+json"
        assert (
            api.post(
                "/v1/transcriptions", json=BODY, headers=auth(sub="kairos")
            ).status_code
            == 403
        )
        invalid = api.post(
            "/v1/transcriptions", json={**BODY, "extra": 1}, headers=auth()
        )
        assert invalid.status_code == 400
        assert invalid.json()["code"] == "VALIDATION_FAILED"


def test_unconfigured_and_unreachable_rooms_are_503():
    with client() as api:
        answer = api.post("/v1/transcriptions", json=BODY, headers=auth())
        assert answer.status_code == 503
        assert answer.headers["retry-after"] == "5"
    failing = Transcriptions(
        lambda: FakeListener(fail=True), FakeSpeechToText(), FakeSink(), 5
    )
    with client(failing) as api:
        assert (
            api.post("/v1/transcriptions", json=BODY, headers=auth()).status_code == 503
        )
