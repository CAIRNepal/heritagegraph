"""scripts/sync_platform_vocab.py: the platform vocabulary is generated, current and stable."""

import importlib.util
from pathlib import Path

import pytest

pytest.importorskip("linkml_runtime")

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT.parent / "ontology" / "HeritageGraph.yaml"
OUT = ROOT / "data" / "platform" / "HeritageGraph-platform.ttl"
HG = "https://cair-nepal.org/heritagegraph/"

if not SCHEMA.is_file():  # the package can be used outside the monorepo
    pytest.skip("platform schema not available", allow_module_level=True)


def _script():
    spec = importlib.util.spec_from_file_location("sync_platform_vocab", ROOT / "scripts" / "sync_platform_vocab.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def rendered():
    sync = _script()
    return sync.render(sync.build(sync.load_schema(SCHEMA)))


def test_committed_file_is_current(rendered):
    assert OUT.read_text() == rendered, "run make mcp-vocab"


def test_generation_is_deterministic(rendered):
    sync = _script()
    assert sync.render(sync.build(sync.load_schema(SCHEMA))) == rendered


@pytest.mark.parametrize("code", ["located_in", "dedicated_to", "commissioned_by"])
def test_relation_codes_are_declared(rendered, code):
    assert f"hg:{code} a owl:ObjectProperty" in rendered


def test_slots_are_declared_at_their_slot_uri(rendered):
    assert "hg:hasReligiousTradition a owl:ObjectProperty" in rendered


def test_a_code_with_a_slot_is_tied_to_the_slot_uri(rendered):
    """has_religious_tradition is also a relation code; its hg:<code> form is
    declared (the platform can publish it, as it does hg:is_component_of) and
    marked equivalent to the slot_uri the data normally uses."""
    block = rendered.split("hg:has_religious_tradition a owl:ObjectProperty", 1)[1].split("\n\n", 1)[0]
    assert "owl:equivalentProperty hg:hasReligiousTradition" in block


def test_readable_labels():
    sync = _script()
    assert sync.readable("ArchitecturalStructure") == "Architectural structure"
    assert sync.readable("has_religious_tradition") == "has religious tradition"
