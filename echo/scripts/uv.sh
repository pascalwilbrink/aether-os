#!/bin/sh
# Runs uv for the workspace's scripts (package.json): Echo is Python, so
# `pnpm start:dev`, `pnpm test` and the others reach it through uv. Without uv,
# Echo is skipped with a note, except in CI, where that's an error.
if command -v uv >/dev/null 2>&1; then
  exec uv "$@"
fi
if [ -n "$CI" ]; then
  echo "echo: uv is required (https://docs.astral.sh/uv/)" >&2
  exit 1
fi
echo "echo: skipped, uv isn't installed (https://docs.astral.sh/uv/)" >&2
exit 0
