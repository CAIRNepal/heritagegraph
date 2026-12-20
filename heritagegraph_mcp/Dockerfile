# HeritageGraph MCP server, hosted over streamable HTTP.
#
#   docker build -t heritagegraph-mcp heritagegraph_mcp
#   docker run -p 8080:8080 -e MCP_API_KEYS=... heritagegraph-mcp
#
# Dependencies are installed in a builder stage; the runtime image holds the
# virtualenv, the package, the ontology data and the query packs, and runs as
# a non-root user.

FROM python:3.12-slim AS builder
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt

FROM python:3.12-slim AS runtime
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MCP_TRANSPORT=streamable-http \
    MCP_HOST=0.0.0.0 \
    MCP_PORT=8080 \
    HG_LEARNED_STORE=/var/lib/heritagegraph/learned_queries.jsonl
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin hg \
    && mkdir -p /var/lib/heritagegraph \
    && chown hg /var/lib/heritagegraph
COPY --from=builder /opt/venv /opt/venv
WORKDIR /app
COPY heritagegraph_mcp ./heritagegraph_mcp
COPY data ./data
COPY queries ./queries
USER hg
VOLUME ["/var/lib/heritagegraph"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=4)"
CMD ["python", "-m", "heritagegraph_mcp"]
