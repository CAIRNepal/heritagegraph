"""Read-only MCP server for the published HeritageGraph catalog.

Run (from heritage_graph/, with ``pip install -r requirements-mcp.txt``)::

    DJANGO_ENV=development python mcp_server.py            # stdio, for local clients
    MCP_TRANSPORT=streamable-http python mcp_server.py     # HTTP, behind a proxy

The tools call ``apps.search.services``; they cannot see unpublished or
restricted records. Anonymous and rate limited. See specs/009-search-and-retrieval.
"""

import os

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings")
django.setup()

from apps.search import mcp_tools  # noqa: E402
from mcp.server.fastmcp import FastMCP  # noqa: E402

mcp = FastMCP("heritagegraph-catalog")
mcp.tool()(mcp_tools.search_catalog)
mcp.tool()(mcp_tools.get_record)
mcp.tool()(mcp_tools.lookup_vocabulary)

if __name__ == "__main__":
    mcp.run(transport=os.environ.get("MCP_TRANSPORT", "stdio"))
