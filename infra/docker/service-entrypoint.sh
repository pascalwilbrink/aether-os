#!/bin/sh
# Entrypoint of every NestJS service's image (<service>/Dockerfile):
#   start    (the default) runs the service
#   migrate  applies its database migrations, as its own step before a
#            release takes traffic (docs/engineering.md, Databases)
#   anything else runs as given (e.g. `node -e ...`)
set -e
case "${1:-start}" in
  start) exec node dist/src/main.js ;;
  migrate) exec node node_modules/typeorm/cli.js migration:run -d dist/src/database/data-source.js ;;
  *) exec "$@" ;;
esac
