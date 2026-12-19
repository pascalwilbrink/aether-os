#!/usr/bin/env bash
# Prints, as a GitHub Actions matrix (JSON), the container images CI builds:
#
#   affected-images.sh <base-ref> [--all-in-one]
#
#   {"include":[{"image":"polis","dockerfile":"polis/Dockerfile","context":"."}, ...]}
#
# - Every image when there's no usable base, or when a change can affect them
#   all: the workspace files affected-filter.sh treats as global, plus
#   .dockerignore and infra/docker/.
# - Otherwise the images of the packages affected-filter.sh selects (changed
#   since <base>, and their dependents) that have a Dockerfile, so a Krepis
#   change rebuilds every service; Echo's when echo/ changed (it's built
#   from its own directory), and the sandboxes' (infra/sandbox/dev and
#   infra/sandbox/php, images agents' sandboxes run) when they changed.
# - The all-in-one image (the root Dockerfile, which builds everything) only
#   when everything is selected, when its own files changed, or with
#   --all-in-one (CI passes it on pushes to main).
set -euo pipefail

base="${1:-}"
all_in_one="${2:-}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

# Every package directory with a Dockerfile, relative to the root.
image_dirs() {
  pnpm ls -r --depth -1 --json "$@" 2>/dev/null \
    | jq -r --arg root "$root/" '.[].path | ltrimstr($root)' \
    | while read -r dir; do
        # An if, not `[[ ]] && echo`: that leaves status 1 when the last
        # package has no Dockerfile, which pipefail and set -e turn into exit 1.
        if [[ -f "$dir/Dockerfile" && "$dir" != "$root" ]]; then echo "$dir"; fi
      done
}

everything=false
changed=""
if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git rev-parse --verify --quiet "$base^{commit}" >/dev/null; then
  echo "No usable base ref ('$base'): building every image." >&2
  everything=true
else
  changed="$(git diff --name-only "$base" HEAD)"
  global='^(pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json|\.npmrc|\.github/|\.dockerignore|infra/docker/)'
  if grep -Eq "$global" <<<"$changed"; then
    echo "Workspace-wide or image-wide files changed: building every image." >&2
    everything=true
  fi
fi

if $everything; then
  dirs="$(image_dirs --filter '!aether-os'; echo echo; echo infra/sandbox/dev; echo infra/sandbox/php)"
  all_in_one=--all-in-one
else
  dirs="$(image_dirs --filter "...[$base]" --filter '!aether-os')"
  grep -q '^echo/' <<<"$changed" && dirs="$(printf '%s\necho' "$dirs")"
  for sandbox in dev php; do
    grep -q "^infra/sandbox/$sandbox/" <<<"$changed" && dirs="$(printf '%s\ninfra/sandbox/%s' "$dirs" "$sandbox")"
  done
  grep -Eq '^Dockerfile$' <<<"$changed" && all_in_one=--all-in-one
fi

{
  { sort -u <<<"$dirs" | grep -v '^$' || true; } | while read -r dir; do
    if [[ "$dir" == echo ]]; then
      # Python, outside the Node build: its own directory is the context.
      jq -nc '{image: "echo", dockerfile: "echo/Dockerfile", context: "echo"}'
    elif [[ "$dir" == infra/sandbox/* ]]; then
      # Not a package: nothing of the workspace goes in.
      jq -nc --arg dir "$dir" '{image: "sandbox-\($dir | split("/") | last)", dockerfile: "\($dir)/Dockerfile", context: $dir}'
    else
      jq -nc --arg dir "$dir" '{image: ($dir | split("/") | last), dockerfile: "\($dir)/Dockerfile", context: "."}'
    fi
  done
  if [[ "$all_in_one" == --all-in-one ]]; then
    jq -nc '{image: "all-in-one", dockerfile: "Dockerfile", context: "."}'
  fi
} | jq -sc '{include: .}'
