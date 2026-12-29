"""Echo's own token, for its calls to other services: client credentials at
Pistis (`client_secret_basic`, the token endpoint discovered), cached until a
minute before it expires, like Krepis's ClientCredentialsServiceTokens."""

import asyncio
import time

import httpx
import jwt


class ServiceTokenError(Exception):
    """Pistis gave no token."""


class ServiceTokens:
    def __init__(
        self,
        issuer: str,
        client_id: str,
        client_secret: str,
        scope: str,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self.issuer = issuer.rstrip("/")
        self.auth = (client_id, client_secret)
        self.scope = scope
        self.http = http or httpx.AsyncClient(timeout=5)
        self._endpoint: str | None = None
        self._cached: tuple[str, float] | None = None
        self._lock = asyncio.Lock()

    def invalidate(self) -> None:
        self._cached = None

    async def token(self) -> str:
        async with self._lock:
            if self._cached and self._cached[1] - 60 > time.time():
                return self._cached[0]
            try:
                response = await self.http.post(
                    await self.endpoint(),
                    auth=self.auth,
                    data={"grant_type": "client_credentials", "scope": self.scope},
                )
                response.raise_for_status()
                token = response.json()["access_token"]
            except (httpx.HTTPError, KeyError, ValueError) as error:
                raise ServiceTokenError(
                    f"Could not get a service token from Pistis: {error}"
                ) from error
            expires = jwt.decode(token, options={"verify_signature": False}).get(
                "exp", 0
            )
            self._cached = (token, float(expires))
            return token

    async def endpoint(self) -> str:
        if self._endpoint is None:
            response = await self.http.get(
                f"{self.issuer}/.well-known/openid-configuration"
            )
            response.raise_for_status()
            self._endpoint = str(response.json()["token_endpoint"])
        return self._endpoint
