"""Pistis's tokens, checked as Krepis's TokenVerifier checks them
(../../../krepis/src/auth/token-verifier.ts): the issuer's keys, `iss`,
`aud: aether-os`, `typ: at+jwt`, expiry; then a platform service's own token
(`sub_type: service`, no organization) with the permission asked, from a
caller Echo trusts."""

from dataclasses import dataclass
from typing import Any

import jwt

ALGORITHMS = ["ES256", "ES384", "RS256", "PS256", "EdDSA"]


class Unauthorized(Exception):
    """No token, or one that isn't valid: 401."""


class Forbidden(Exception):
    """A valid token that may not do this: 403."""


@dataclass(frozen=True)
class Caller:
    sub: str
    scopes: frozenset[str]


class TokenVerifier:
    def __init__(
        self,
        issuer: str,
        callers: frozenset[str],
        jwks_url: str | None = None,
        jwks: dict[str, Any] | None = None,
    ) -> None:
        self.issuer = issuer
        self.callers = callers
        self._local = jwt.PyJWKSet.from_dict(jwks) if jwks else None
        self._remote = (
            None
            if jwks
            else jwt.PyJWKClient(
                jwks_url or f"{issuer.rstrip('/')}/jwks", cache_keys=True
            )
        )

    def _key(self, token: str) -> Any:
        if self._local is not None:
            kid = jwt.get_unverified_header(token).get("kid")
            for key in self._local.keys:
                if kid is None or key.key_id == kid:
                    return key.key
            raise Unauthorized("Unknown signing key")
        assert self._remote is not None
        return self._remote.get_signing_key_from_jwt(token).key

    def verify(self, authorization: str | None) -> Caller:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise Unauthorized("A bearer token is required")
        token = authorization[7:].strip()
        try:
            if jwt.get_unverified_header(token).get("typ") != "at+jwt":
                raise Unauthorized("Not an access token")
            claims = jwt.decode(
                token,
                self._key(token),
                algorithms=ALGORITHMS,
                audience="aether-os",
                issuer=self.issuer,
                leeway=5,
                options={"require": ["exp", "iat", "sub"]},
            )
        except Unauthorized:
            raise
        except (jwt.PyJWTError, jwt.PyJWKClientError) as error:
            raise Unauthorized(str(error)) from error
        if claims.get("sub_type") != "service" or claims.get("org_id"):
            raise Forbidden("Only platform services may call Echo")
        return Caller(
            sub=str(claims["sub"]),
            scopes=frozenset(str(claims.get("scope", "")).split()),
        )

    def require(self, authorization: str | None, permission: str) -> Caller:
        """The caller, when it's a trusted platform service with `permission`."""
        caller = self.verify(authorization)
        if caller.sub not in self.callers or permission not in caller.scopes:
            raise Forbidden(f"{permission} for a trusted caller is required")
        return caller
