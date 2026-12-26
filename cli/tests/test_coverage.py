"""Every API operation has a command, or a written reason not to."""

import re

from heritagegraph_cli.commands import api, auth, dates, misc, operations, records, remote, submit

# (pattern on "METHOD path", why there is no command). `hg api` still reaches these.
EXCLUDED = [
    (r" data/ocr-", "Document OCR is suspended on the platform."),
    (r" data/(submissions|moderations|form-submit)", "Legacy flat submissions, kept read-only for old data."),
    (r" data/projects/bundle-upload/", "Retired; datasets go through hg submit."),
    (r" data/(testme|testthelogin)", "Test routes."),
    (r"^PUT cidoc/", "The same change is made with PATCH (hg record edit)."),
    (r" (search/click|stories/[^/]+/played)/", "Usage counters for the web pages."),
    (r" stories/narrator/check/", "Internal check of the story voice."),
    (r" assistant/(context|session/verify)/", "Used between the web app and the assistant."),
    (r" cidoc/assist/suggest-field/", "Inline help for the web form."),
]


def normal(line: str) -> str:
    return re.sub(r"\{[^}]*\}", "{}", line)


def covered() -> set[str]:
    have = set()
    for op in operations.OPERATIONS:
        have.add(normal(f"{op.method} {op.path}"))
        if op.method == "PATCH":
            have.add(normal(f"PUT {op.path}"))
    for module in (api, auth, dates, misc, records, remote, submit):
        have.update(normal(line) for line in module.COVERS)
    return have


def server_operations() -> list[str]:
    with open("tests/api_operations.txt", encoding="utf8") as handle:
        return [line.strip() for line in handle if line.strip() and not line.startswith("#")]


def test_every_operation_has_a_command_or_a_reason():
    have = covered()
    missing = [
        line for line in server_operations()
        if normal(line) not in have and not any(re.search(pattern, line) for pattern, _ in EXCLUDED)
    ]  # fmt: skip
    assert not missing, "\n".join(missing)


def test_commands_only_call_routes_the_server_has():
    known = {normal(line) for line in server_operations()}
    called = {normal(f"{op.method} {op.path}") for op in operations.OPERATIONS}
    for module in (auth, dates, misc, records, remote, submit):
        called.update(normal(line) for line in module.COVERS)
    assert not sorted(called - known)


def test_no_exclusion_is_stale():
    lines = server_operations()
    stale = [pattern for pattern, _ in EXCLUDED if not any(re.search(pattern, line) for line in lines)]
    assert not stale
