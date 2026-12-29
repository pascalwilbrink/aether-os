from fastapi.testclient import TestClient

from echo.config import load_settings
from echo.main import create_app

client = TestClient(create_app(load_settings({})))


def test_live():
    assert client.get("/health/live").json() == {"status": "ok", "service": "echo"}


def test_health():
    body = client.get("/health").json()
    assert body["service"] == "echo"
    assert body["status"] == "ok"


def test_settings_defaults():
    settings = load_settings({})
    assert settings.port == 3017
