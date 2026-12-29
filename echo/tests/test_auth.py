import pytest

from echo.auth import Forbidden, TokenVerifier, Unauthorized
from tests.fakes import ISSUER, Keys

keys = Keys()
verifier = TokenVerifier(ISSUER, frozenset({"synaxis"}), jwks=keys.jwks)


def test_a_trusted_platform_service():
    caller = verifier.require(f"Bearer {keys.token()}", "platform:manage")
    assert caller.sub == "synaxis"


@pytest.mark.parametrize(
    "token",
    [
        None,
        "Basic abc",
        "Bearer nonsense",
        f"Bearer {keys.token(typ='JWT')}",
        f"Bearer {keys.token(iss='https://elsewhere')}",
        f"Bearer {keys.token(aud='other')}",
        f"Bearer {keys.token(exp=1)}",
    ],
)
def test_invalid_tokens(token):
    with pytest.raises(Unauthorized):
        verifier.require(token, "platform:manage")


@pytest.mark.parametrize(
    "token",
    [
        keys.token(sub="kairos"),
        keys.token(scope="platform:read"),
        keys.token(sub_type="user"),
        keys.token(org_id="o1"),
    ],
)
def test_refused_callers(token):
    with pytest.raises(Forbidden):
        verifier.require(f"Bearer {token}", "platform:manage")


def test_another_key():
    other = Keys()
    with pytest.raises(Unauthorized):
        verifier.require(f"Bearer {other.token()}", "platform:manage")
