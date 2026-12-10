#!/usr/bin/env bash
# Load the ontology + data into the compose Oxigraph store (default graph).
set -euo pipefail
URL="${OXIGRAPH_URL:-http://127.0.0.1:7878}"
for f in "$@"; do
  curl -fsS -X POST -H 'Content-Type: text/turtle' --data-binary @"$f" "$URL/store?default" && echo "loaded $f"
done
# usage: scripts/load_oxigraph.sh data/HeritageGraph.ttl data/kathmandu-mini-abox.ttl your-data.ttl
