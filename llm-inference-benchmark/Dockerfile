# syntax=docker/dockerfile:1.7
#
# API image. The Python application serves the prepared static console and the
# compiled snapshot probe; it does not run the Bun development server.
#
# Public defaults only. A caller may override the base images for a mirror and
# pass UV_INDEX_URL / NPM_REGISTRY for a private package proxy. Never bake a
# registry credential, site name, tenant, runner label or release destination
# into this file.
ARG PYTHON_IMAGE=python:3.13-slim
ARG BUN_IMAGE=oven/bun:1.4.5-slim
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.11.28

FROM ${BUN_IMAGE} AS web-build
ARG NPM_REGISTRY=""
WORKDIR /build/apps/web
COPY apps/web/package.json apps/web/bun.lock ./
RUN if [ -n "$NPM_REGISTRY" ]; then \
        bun install --frozen-lockfile --registry "$NPM_REGISTRY"; \
    else \
        bun install --frozen-lockfile; \
    fi
COPY config/slo_presets.json /build/config/slo_presets.json
COPY apps/web ./
RUN bun run build
RUN mkdir -p /out \
    && bun build --compile scripts/snapshot-probe.ts --outfile /out/snapshot-probe

FROM ${UV_IMAGE} AS uv-bin

FROM ${PYTHON_IMAGE} AS runtime
ARG UV_INDEX_URL=""

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_CACHE_DIR=/tmp/uv-cache \
    HOST=0.0.0.0 \
    PORT=8888 \
    GUIDELLM__MAX_WORKER_PROCESSES=4 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    TOKENIZERS_PARALLELISM=false

COPY --from=uv-bin /uv /uvx /bin/
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN if [ -n "$UV_INDEX_URL" ]; then \
        uv sync --frozen --no-dev --no-install-project --index-url "$UV_INDEX_URL"; \
    else \
        uv sync --frozen --no-dev --no-install-project; \
    fi

COPY apps ./apps
COPY config ./config
COPY data ./data
COPY public ./public
COPY scripts ./scripts
COPY tokenizers ./tokenizers
COPY --from=web-build /build/apps/web/public ./apps/web/public
COPY --from=web-build /out/snapshot-probe ./bin/snapshot-probe

RUN chmod 0755 ./bin/snapshot-probe \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin app \
    && mkdir -p /tmp/uv-cache \
    && chown -R app:app /app /tmp/uv-cache

USER app
EXPOSE 8888
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8888/api/meta', timeout=3)"

# The importable factory is the application entrypoint. The static console was
# copied above, so the API serves the prepared local bundle.
CMD ["uv", "run", "--no-sync", "uvicorn", "apps.api.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8888", "--timeout-graceful-shutdown", "5"]
