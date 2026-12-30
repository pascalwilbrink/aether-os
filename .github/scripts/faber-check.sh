#!/usr/bin/env bash
# Runs `faber check` (faber/CLAUDE.md) on the services CI selected.
#
#   faber-check.sh [<pnpm filter arguments>...]
#
# The arguments are affected-filter.sh's output (none: everything).
# - Faber or deploy/ selected, a faber.yaml changed, or everything: every
#   service and app with a faber.yaml and all of deploy/ (the platform's and
#   Pistis's programs read every descriptor), building any service that
#   isn't built yet (Faber reads a service's environment from its build, an
#   app's from its .env.example).
# - Otherwise: the selected services with a faber.yaml and their programs
#   under deploy/ (the Build step has built them).
set -euo pipefail

selected="$(pnpm -r "$@" exec sh -c 'basename "$PWD"' 2>/dev/null || true)"

# Services at the root, apps under ui/ (named by their directory, as Faber does).
described=()
declare -A dirs=()
for file in */faber.yaml ui/*/faber.yaml; do
  [[ -e "$file" ]] || continue
  dir="$(dirname "$file")"
  described+=("$(basename "$dir")")
  dirs["$(basename "$dir")"]="$dir"
done

# A changed descriptor can change the platform's program (its databases,
# BOOTSTRAP.md's secrets) and a mobile app's (apps/<app>/) Pistis's program
# (its client): the base is in the filter, --filter=...[<base>].
descriptors_changed=false
base="$(grep -o '\.\.\.\[[^]]*\]' <<<"$*" | head -n1 | sed 's/^\.\.\.\[//; s/\]$//' || true)"
if [[ -n "$base" ]] && git diff --name-only "$base" HEAD | grep -Eq '^([^/]+|ui/[^/]+|apps/[^/]+)/faber\.yaml$'; then
  descriptors_changed=true
fi

services=()
full=false
if [[ $# -eq 0 ]] || $descriptors_changed || grep -Eqx 'faber|deploy' <<<"$selected"; then
  full=true
  services=("${described[@]}")
  unbuilt=()
  for service in "${services[@]}"; do
    dir="${dirs[$service]}"
    # An app's variables are its .env.example: nothing to build.
    [[ -e "$dir/.env.example" && ! -e "$dir/libs" ]] && continue
    [[ -e "$dir/dist/libs/core/src/config/env.js" ]] || unbuilt+=("--filter=$service...")
  done
  if [[ ${#unbuilt[@]} -gt 0 ]]; then
    echo "Building the services faber check reads: ${unbuilt[*]}"
    pnpm "${unbuilt[@]}" build
  fi
else
  for service in "${described[@]}"; do
    grep -qx "$service" <<<"$selected" && services+=("$service")
  done
fi

if [[ ${#services[@]} -eq 0 ]]; then
  echo "No deployment descriptors to check."
  exit 0
fi

[[ -e faber/dist/cli.js ]] || pnpm --filter @aether-os/faber build
if $full; then
  node faber/dist/cli.js check
else
  node faber/dist/cli.js check "${services[@]}"
fi
