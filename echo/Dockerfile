# syntax=docker/dockerfile:1.7
# Echo's image (Python, uv). Build from this directory:
#
#   docker build -t aether-os/echo echo
#   docker run --env-file echo/.env -p 3017:3017 aether-os/echo

FROM ghcr.io/astral-sh/uv:0.8-python3.13-bookworm-slim AS build
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev

FROM python:3.13-slim-bookworm
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 PORT=3017
WORKDIR /app
COPY --from=build /app /app
RUN useradd --system --uid 10001 echo
USER echo
EXPOSE 3017
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import os,urllib.request;urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/health/live',timeout=3)"
CMD ["echo-server"]
