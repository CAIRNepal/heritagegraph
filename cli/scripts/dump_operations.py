"""Write the platform's API operations from its OpenAPI schema.

    cd <heritagegraph>/heritage_graph && python manage.py spectacular --file schema.yaml
    python scripts/dump_operations.py <path>/schema.yaml > tests/api_operations.txt

Paths are relative to /api/v1/. A ``data/api/`` path is dropped when the same
route also exists without the ``api/`` segment.
"""

import sys

import yaml

METHODS = ("get", "post", "put", "patch", "delete")


def main(path: str) -> None:
    with open(path, encoding="utf8") as handle:
        schema = yaml.safe_load(handle)
    ops = {
        (method.upper(), url.removeprefix("/api/v1/"))
        for url, item in schema["paths"].items()
        if url.startswith("/api/v1/")
        for method in item
        if method in METHODS
    }
    for method, url in sorted(ops, key=lambda o: (o[1], o[0])):
        if url.startswith("data/api/") and (method, url.replace("data/api/", "data/", 1)) in ops:
            continue
        print(method, url)


if __name__ == "__main__":
    main(sys.argv[1])
