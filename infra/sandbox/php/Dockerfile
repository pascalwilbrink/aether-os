# A sandbox image for agents that work on PHP: Laravel applications and
# Composer packages. PHP with the extensions Laravel and its usual packages
# want, Composer, git and unzip. Hephaestus runs it like any sandbox image
# (hephaestus/CLAUDE.md, Sandboxes): as SANDBOX_USER, read-only root,
# /workspace a tmpfs, and the network only through its proxy. Agent versions
# choose it with `runtime.sandboxImage` once it's in Hephaestus's
# SANDBOX_IMAGES, with `runtime.networkAccess: restricted` and Composer's
# hosts in `runtime.allowedHosts` (they aren't allowed by default):
# repo.packagist.org, packagist.org, api.github.com, codeload.github.com.
#
#   docker build -t aether-os/sandbox-php infra/sandbox/php
FROM composer:2.8 AS composer

FROM php:8.4-cli-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates git openssh-client unzip jq \
    libicu-dev libzip-dev libpq-dev \
  # SQLite, mbstring, dom, curl and tokenizer are in the base image already.
  && docker-php-ext-install -j"$(nproc)" \
    bcmath intl pcntl pdo_mysql pdo_pgsql zip \
  && rm -rf /var/lib/apt/lists/*

COPY --from=composer /usr/bin/composer /usr/local/bin/composer

# The container's own memory limit counts, not PHP's (PHPStan, Composer).
RUN echo 'memory_limit = -1' > "$PHP_INI_DIR/conf.d/sandbox.ini"

# HOME is /workspace in a sandbox; keep Composer's home and cache there too
# (the only writable place besides /tmp, which is noexec).
ENV COMPOSER_HOME=/workspace/.composer \
  COMPOSER_CACHE_DIR=/workspace/.composer/cache \
  COMPOSER_NO_INTERACTION=1 \
  CI=true

USER 1000:1000
WORKDIR /workspace
