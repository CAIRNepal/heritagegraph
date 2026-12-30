"""One rule for when two names are the same, in Python and in the database."""

from apps.cidoc_data.models import Deity
from apps.cidoc_data.names import NormName, norm_name
from django.db import connection
from django.test import TestCase


class NormNameTest(TestCase):
    def test_postgresql_translates_the_no_break_space_and_nothing_else(self):
        query = Deity.objects.annotate(n=NormName("name")).query
        compiler = query.get_compiler("default")
        sql, _params = query.annotations["n"].as_postgresql(compiler, connection)
        # One backslash: two would list "\", "0" and "A" as characters to delete.
        self.assertIn("U&'\\00A0', ' '", sql)
        self.assertNotIn("\\\\00A0", sql)

    def test_the_database_agrees_with_python(self):
        name = "  Test AAA 1000\u00a0Vihar  "
        Deity.objects.create(name=name)
        found = Deity.objects.annotate(n=NormName("name")).values_list("n", flat=True)
        self.assertEqual(found.get(), norm_name(name))
        self.assertEqual(norm_name(name), "test aaa 1000 vihar")
