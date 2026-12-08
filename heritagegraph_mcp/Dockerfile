FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY heritagegraph_mcp ./heritagegraph_mcp
COPY data ./data
COPY queries ./queries
RUN useradd -u 10001 -m hg && mkdir -p /var/lib/heritagegraph && chown hg /var/lib/heritagegraph
USER hg
ENV MCP_TRANSPORT=streamable-http MCP_HOST=0.0.0.0 MCP_PORT=8080 \
    HG_LEARNED_STORE=/var/lib/heritagegraph/learned_queries.jsonl
EXPOSE 8080
HEALTHCHECK CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8080/healthz')"
CMD ["python", "-m", "heritagegraph_mcp"]
