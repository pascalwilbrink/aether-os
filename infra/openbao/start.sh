#!/bin/sh
# Starts the local OpenBao like its dev mode (unsealed, the root token
# `dev-root-token`, KV v2 at `secret/`), but with its data on a volume, so
# secrets survive a restart. The first start initializes it and keeps the
# unseal key beside the data: fine on a developer's machine, never elsewhere.
set -eu

export BAO_ADDR=http://127.0.0.1:8200
ROOT_TOKEN=dev-root-token
KEYS=/openbao/file/init.json

chown -R openbao:openbao /openbao/file
su-exec openbao bao server -config=/openbao-local/config.hcl &
server=$!
trap 'kill -TERM "$server"; wait "$server"; exit 0' TERM INT

# `bao status` exits 2 while it's sealed or not initialized, 1 while it
# doesn't answer yet.
while :; do
  code=0
  bao status >/dev/null 2>&1 || code=$?
  [ "$code" = 1 ] || break
  kill -0 "$server" 2>/dev/null || exit 1
  sleep 0.2
done

if ! bao operator init -status >/dev/null 2>&1; then
  umask 077
  bao operator init -key-shares=1 -key-threshold=1 -format=json >"$KEYS.tmp"
  mv "$KEYS.tmp" "$KEYS"
fi

# One line of JSON; `field <name>` is its string, or its list's first one.
field() {
  tr -d ' \n' <"$KEYS" | sed -E "s/.*\"$1\":\[?\"([^\"]+)\".*/\1/"
}

if ! bao status >/dev/null 2>&1; then
  bao operator unseal "$(field unseal_keys_b64)" >/dev/null
fi

# Both only the first time (or when a first start was cut short).
if ! BAO_TOKEN=$ROOT_TOKEN bao token lookup >/dev/null 2>&1; then
  BAO_TOKEN=$(field root_token) \
    bao token create -id="$ROOT_TOKEN" -policy=root -orphan >/dev/null
fi
export BAO_TOKEN=$ROOT_TOKEN
if ! bao read sys/mounts/secret >/dev/null 2>&1; then
  bao secrets enable -path=secret -version=2 kv >/dev/null
fi

echo "OpenBao is ready: unsealed, its data in the openbao-data volume."
wait "$server"
