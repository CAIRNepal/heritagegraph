"""What the server tells clients it holds matches the graph it serves."""

import json
from pathlib import Path

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.server import INSTRUCTIONS, build_instructions

PROFILE = Path(__file__).resolve().parents[1] / "data" / "platform" / "graph-profile.json"


def _settings(profile):
    s = Settings()
    s.graph_profile = profile
    return s


def test_demo_data_keeps_the_demo_text():
    assert build_instructions(_settings("none")) == INSTRUCTIONS


def test_the_platform_profile_describes_the_platform_graph():
    text = build_instructions(_settings(str(PROFILE)))
    assert "temples and other structures (219)" in text
    assert "deities (14)" in text and "and people (2)" in text
    assert "Wikidata" in text and "Kumari" not in text and "Guthi" not in text


def test_unknown_classes_get_a_readable_name(tmp_path):
    p = tmp_path / "profile.json"
    p.write_text(json.dumps({"classes": {"https://cair-nepal.org/heritagegraph/IntangibleHeritage": 3}}))
    assert "intangible heritage (3)" in build_instructions(_settings(str(p)))


def test_a_missing_profile_falls_back_to_the_demo_text(tmp_path):
    assert build_instructions(_settings(str(tmp_path / "nope.json"))) == INSTRUCTIONS
