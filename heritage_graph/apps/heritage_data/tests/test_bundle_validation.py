"""Validator seam: ``validate(files)`` and ``files_from_zip(data)``."""

import io
import struct
import zipfile

from apps.heritage_data import bundle_validation as bv
from django.test import SimpleTestCase, override_settings

from .bundle_helpers import GRAPH, LABEL, QUAD, make_bundle, make_zip


def codes(result):
    return {e["code"] for e in result.errors}


class ValidateTests(SimpleTestCase):
    def test_valid_bundle(self):
        r = bv.validate(make_bundle())
        self.assertEqual(r.errors, [])
        s = r.summary
        self.assertEqual(s["named_graph"], GRAPH)
        self.assertEqual(s["quad_count"], 1)
        self.assertEqual(s["sensitivity_counts"], {"public": 2, "restricted": 1})
        self.assertTrue(s["restricted_distribution"])
        self.assertTrue(s["has_shacl_report"])
        self.assertFalse(s["has_diff_report"])
        self.assertIn("bundle.json", s["files"])
        self.assertEqual(r.bundle_id, "bundle-1")

    def test_empty_bundle(self):
        self.assertIn("empty_bundle", codes(bv.validate({})))

    def test_empty_graph(self):
        r = bv.validate(make_bundle(nq=b"\n"))
        self.assertIn("empty_graph", codes(r))

    def test_oversized_total(self):
        with override_settings(BUNDLE_MAX_UNCOMPRESSED_BYTES=100):
            self.assertIn("too_large", codes(bv.validate(make_bundle())))

    def test_tampered_file(self):
        files = make_bundle()
        files["provenance.ttl"] = b"# tampered\n"
        r = bv.validate(files)
        self.assertEqual(
            [e["file"] for e in r.errors if e["code"] == "checksum_mismatch"],
            ["provenance.ttl"],
        )

    def test_missing_bundle_json(self):
        files = make_bundle()
        del files["bundle.json"]
        self.assertIn("missing_bundle_json", codes(bv.validate(files)))

    def test_bundle_json_not_json(self):
        files = make_bundle()
        files["bundle.json"] = b"not json"
        self.assertIn("invalid_bundle_json", codes(bv.validate(files)))

    def test_bundle_json_missing_fields(self):
        files = make_bundle()
        files["bundle.json"] = b'{"bundle_id": "x"}'
        self.assertIn("invalid_bundle_json", codes(bv.validate(files)))

    def test_unexpected_file_name(self):
        r = bv.validate(make_bundle(extra={"evil.sh": b"x"}))
        self.assertIn("unexpected_file", codes(r))

    def test_uncovered_file(self):
        r = bv.validate(make_bundle(skip_checksum=("provenance.ttl",)))
        self.assertIn("uncovered_file", codes(r))

    def test_quad_outside_named_graph(self):
        other = (
            f'<https://example.org/e/2> <{LABEL}> "x" '
            "<https://example.org/graph/other> .\n"
        )
        r = bv.validate(make_bundle(nq=(QUAD + other).encode()))
        self.assertIn("quad_outside_named_graph", codes(r))

    def test_triple_in_default_graph_rejected(self):
        t = f'<https://example.org/e/2> <{LABEL}> "x" .\n'
        r = bv.validate(make_bundle(nq=(QUAD + t).encode()))
        self.assertIn("quad_outside_named_graph", codes(r))

    def test_unparseable_nquads(self):
        r = bv.validate(make_bundle(nq=b"this is not nquads\n"))
        self.assertIn("invalid_nquads", codes(r))

    def test_quad_cap(self):
        two = QUAD + QUAD.replace("/e/1>", "/e/2>")
        with override_settings(BUNDLE_MAX_QUADS=1):
            r = bv.validate(make_bundle(nq=two.encode()))
        self.assertIn("too_many_quads", codes(r))

    def test_all_problems_reported_together(self):
        files = make_bundle(extra={"evil.sh": b"x"})
        files["provenance.ttl"] = b"changed"
        self.assertGreaterEqual(len(bv.validate(files).errors), 2)


class ZipTests(SimpleTestCase):
    def test_roundtrip(self):
        files = make_bundle()
        self.assertEqual(bv.files_from_zip(make_zip(files)), files)

    def test_path_traversal(self):
        data = make_zip({"a": b"x"}, names={"a": "../evil.txt"})
        with self.assertRaises(bv.BundleError) as cm:
            bv.files_from_zip(data)
        self.assertEqual(cm.exception.errors[0]["code"], "unsafe_path")

    def test_nested_and_absolute_paths(self):
        for name in ("06_contribution_bundle/bundle.json", "/etc/passwd", "C:\\x.txt"):
            with self.assertRaises(bv.BundleError, msg=name):
                bv.files_from_zip(make_zip({"a": b"x"}, names={"a": name}))

    def test_symlink_rejected(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            info = zipfile.ZipInfo("bundle.json")
            info.external_attr = 0o120777 << 16
            zf.writestr(info, "target")
        with self.assertRaises(bv.BundleError) as cm:
            bv.files_from_zip(buf.getvalue())
        self.assertEqual(cm.exception.errors[0]["code"], "unsafe_path")

    def test_too_many_members(self):
        data = make_zip({f"f{i}": b"x" for i in range(21)})
        with self.assertRaises(bv.BundleError) as cm:
            bv.files_from_zip(data)
        self.assertEqual(cm.exception.errors[0]["code"], "too_many_files")

    def test_zip_bomb(self):
        data = make_zip({"contribution-graph.nq": b"\0" * (3 * 1024 * 1024)})
        with override_settings(BUNDLE_MAX_UNCOMPRESSED_BYTES=1024 * 1024):
            with self.assertRaises(bv.BundleError) as cm:
                bv.files_from_zip(data)
        self.assertEqual(cm.exception.errors[0]["code"], "too_large")

    def test_zip_bomb_with_lying_header(self):
        raw = bytearray(make_zip({"contribution-graph.nq": b"\0" * (3 * 1024 * 1024)}))
        real = struct.pack("<I", 3 * 1024 * 1024)
        fake = struct.pack("<I", 10)
        i = 0
        while (i := raw.find(real, i)) != -1:
            raw[i : i + 4] = fake
            i += 4
        with override_settings(BUNDLE_MAX_UNCOMPRESSED_BYTES=1024 * 1024):
            with self.assertRaises(bv.BundleError) as cm:
                bv.files_from_zip(bytes(raw))
        self.assertIn(cm.exception.errors[0]["code"], {"too_large", "invalid_zip"})

    def test_not_a_zip(self):
        with self.assertRaises(bv.BundleError) as cm:
            bv.files_from_zip(b"garbage")
        self.assertEqual(cm.exception.errors[0]["code"], "invalid_zip")
