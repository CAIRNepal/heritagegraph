"""HTTP contract for the OpenAPI schema of the public API.

Seam: anonymous GET of /schema/public/ (JSON). The public schema must advertise
the public read endpoints with their parameters, and must not advertise curator
endpoints. The full schema at /schema/ keeps documenting every API.
"""

from rest_framework.test import APITestCase

BASE = "/api/v1/cidoc"


class PublicOpenApiSchemaTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        from rest_framework.test import APIClient

        resp = APIClient().get("/schema/public/?format=json")
        cls.status = resp.status_code
        cls.schema = resp.json() if resp.status_code == 200 else {}
        cls.paths = cls.schema.get("paths", {})

    def test_served_anonymously(self):
        self.assertEqual(self.status, 200)
        self.assertIn("openapi", self.schema)

    def test_lists_public_endpoints(self):
        for path in (
            f"{BASE}/discovery/",
            f"{BASE}/search/",
            f"{BASE}/featured/",
            f"{BASE}/related/",
            f"{BASE}/monuments/{{id}}/",
            f"{BASE}/persons/{{id}}/",
        ):
            self.assertIn(path, self.paths)
            self.assertIn("get", self.paths[path])

    def _param_names(self, path):
        return {p["name"] for p in self.paths[path]["get"].get("parameters", [])}

    def test_documents_query_parameters(self):
        self.assertEqual(
            self._param_names(f"{BASE}/discovery/"),
            {"type", "q", "page", "page_size"},
        )
        self.assertEqual(self._param_names(f"{BASE}/featured/"), {"type", "limit"})
        self.assertEqual(self._param_names(f"{BASE}/search/"), {"q"})
        self.assertTrue(
            {"domain", "id"} <= self._param_names(f"{BASE}/related/")
        )

    def test_discovery_response_shape(self):
        ok = self.paths[f"{BASE}/discovery/"]["get"]["responses"]["200"]
        schema = ok["content"]["application/json"]["schema"]
        if "$ref" in schema:
            name = schema["$ref"].rsplit("/", 1)[-1]
            schema = self.schema["components"]["schemas"][name]
        self.assertEqual(
            set(schema["properties"]),
            {"q", "type", "counts", "results", "page", "page_size", "total",
             "total_pages", "next", "previous"},
        )

    def test_record_is_read_only_and_curator_endpoints_absent(self):
        methods = set(self.paths[f"{BASE}/monuments/{{id}}/"]) - {"parameters"}
        self.assertEqual(methods, {"get"})
        for path in self.paths:
            self.assertTrue(path.startswith(f"{BASE}/"), path)
            for hidden in ("contribute", "assertions", "identity-candidates",
                           "entity-clusters", "review", "my-"):
                self.assertNotIn(hidden, path)


class FullOpenApiSchemaTest(APITestCase):
    def test_full_schema_still_documents_non_public_endpoints(self):
        resp = self.client.get("/schema/?format=json")
        self.assertEqual(resp.status_code, 200)
        paths = resp.json()["paths"]
        self.assertIn(f"{BASE}/discovery/", paths)
        self.assertTrue(
            [p for p in paths if not p.startswith(f"{BASE}/")],
            "full schema should include APIs outside the public cidoc subset",
        )
