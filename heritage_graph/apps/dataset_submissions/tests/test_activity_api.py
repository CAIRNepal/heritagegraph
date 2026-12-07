"""Dataset history on the Activity page.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions.tests.test_activity_api
"""

from django.contrib.auth import get_user_model

from .test_moderation_api import ModerationApiTests as _Base

User = get_user_model()
ACTIVITY = "/api/v1/data/dataset-submissions/activity/"


class DatasetActivityApiTests(_Base):
    """Reuses the moderation fixtures (uploader ``up``, moderator ``mo``)."""

    def rows(self, user, query=""):
        self.client.force_authenticate(user)
        r = self.client.get(ACTIVITY + query)
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["results"]

    def test_anonymous_is_refused(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(ACTIVITY).status_code, (401, 403))

    def test_upload_and_rejection_show_with_who_did_it(self):
        sid = self.upload()
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.reject(sid, reason="Out of scope for the archive.").status_code, 200)
        rows = self.rows(self.mod)
        kinds = [r["activity_type"] for r in rows]
        self.assertIn("rejected", kinds)
        self.assertIn("submitted", kinds)
        rejected = next(r for r in rows if r["activity_type"] == "rejected")
        self.assertEqual(rejected["user"]["username"], "mo")
        self.assertEqual(rejected["kind"], "dataset")
        self.assertEqual(rejected["submission_id"], sid)
        self.assertEqual(rejected["contributor"], "up")
        # Newest first.
        self.assertEqual(rows, sorted(rows, key=lambda r: r["created_at"], reverse=True))

    def test_contributor_sees_only_own_datasets(self):
        mine = self.upload()
        other = User.objects.create_user(username="ot", email="ot@example.com", password="pw")
        from apps.heritage_data import contributor_terms

        contributor_terms.accept(other)
        self.client.force_authenticate(other)
        self.assertEqual(self.rows(other), [])
        self.assertTrue(all(r["submission_id"] == mine for r in self.rows(self.user)))
        self.assertTrue(self.rows(self.user))

    def test_type_filter_and_system_steps(self):
        self.upload()
        rows = self.rows(self.mod, "?type=rejected")
        self.assertEqual(rows, [])
        submitted = self.rows(self.mod, "?type=submitted")
        self.assertTrue(submitted)
        # System steps (validation, queueing) have no actor.
        self.assertTrue(any(r["user"] is None for r in self.rows(self.mod)))
