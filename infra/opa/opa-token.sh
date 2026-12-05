#!/bin/sh
# OPA's access token for Themis's bundle, locally (docker-compose.yml,
# opa-token): client credentials from Pistis, written to
# /token/access-token, every 4 minutes, or 10 seconds after a failure
# (Pistis not started yet).
set -u
PISTIS_TOKEN_URL=${PISTIS_TOKEN_URL:-http://host.docker.internal:3003/oidc/token}
while true; do
  if curl -sf -u opa:opa-dev-secret \
    -d grant_type=client_credentials -d scope=platform:read \
    "$PISTIS_TOKEN_URL" -o /token/response.json; then
    sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p' /token/response.json > /token/access-token.tmp
    rm -f /token/response.json
    if [ -s /token/access-token.tmp ]; then
      mv /token/access-token.tmp /token/access-token
      sleep 240
      continue
    fi
  fi
  sleep 10
done
