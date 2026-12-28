"""No tool output carries a contributor's email address."""

from heritagegraph_mcp.server import redact_emails


def test_emails_are_removed_wherever_they_sit():
    out = redact_emails(
        {"rows": [{"by": {"value": "sita.rai@example.org"}, "iri": "mailto:a+b@uni.edu.np"}],
         "note": "added by ram%40example.com today"}
    )  # fmt: skip
    assert "@" not in str(out) and "%40" not in str(out)
    assert out["note"] == "added by [email removed] today"


def test_other_text_is_untouched():
    value = {"label": "काठमाडौं", "count": 3, "ok": True, "none": None, "lang": "label@ne"}
    assert redact_emails(value) == value
