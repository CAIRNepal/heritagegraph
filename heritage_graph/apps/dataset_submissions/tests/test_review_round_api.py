"""Changes requested, resubmission, and asking for a published dataset to be withdrawn."""

from apps.heritage_data.models import Notification

from apps.dataset_submissions.models import DatasetSubmission, DatasetWithdrawalRequest
from apps.dataset_submissions.models import SubmissionStatus as S
from apps.dataset_submissions.transitions import transition
from apps.dataset_submissions.tests.test_upload_api import URL, DatasetSubmissionApiTests


class ReviewRoundTests(DatasetSubmissionApiTests):
    def submit(self):
        self.client.force_authenticate(self.user)
        response = self.upload()
        self.assertEqual(response.data["status"], S.PENDING_REVIEW, response.data)
        return DatasetSubmission.objects.get(pk=response.data["id"])

    def test_changes_requested_then_corrected(self):
        sub = self.submit()
        url = f"{URL}{sub.pk}/request-changes/"
        body = {"note": "Fix the label", "comments": [{"subject": "x", "comment": "Spelling"}]}
        self.assertEqual(self.client.post(url, body, format="json").status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 401)
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 400)
        response = self.client.post(url, body, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], S.CHANGES_REQUESTED)
        self.assertEqual(response.data["review_comments"][0]["comment"], "Spelling")
        self.assertTrue(Notification.objects.filter(user=self.user).exists())
        self.client.force_authenticate(self.user)
        again = self.upload(resubmission_of=str(sub.pk))
        self.assertEqual(again.status_code, 201, again.data)

    def test_withdrawal_needs_the_owner_and_a_second_person(self):
        sub = self.submit()
        url = f"{URL}{sub.pk}/withdrawal/"
        self.assertEqual(self.client.post(url, {"reason": "Consent"}).status_code, 409)
        transition(sub, S.APPROVED, actor=self.mod)
        transition(sub, S.IMPORTED)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(url, {"reason": "Consent"}).status_code, 403)
        self.client.force_authenticate(self.user)
        first = self.client.post(url, {"reason": "Consent withdrawn"})
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.client.post(url, {"reason": "Again"}).status_code, 200)
        decide = f"{URL}withdrawals/{first.data['id']}/decide/"
        self.assertEqual(self.client.post(decide, {"decision": "refuse"}).status_code, 403)
        self.client.force_authenticate(self.mod)
        self.assertEqual(len(self.client.get(f"{URL}withdrawals/").data["results"]), 1)
        done = self.client.post(decide, {"decision": "refuse", "note": "Still consented"})
        self.assertEqual(done.status_code, 200, done.data)
        self.assertEqual(self.client.post(decide, {"decision": "approve"}).status_code, 409)
        self.assertEqual(DatasetWithdrawalRequest.objects.get().status, "refused")


# The parent's own tests already run in test_upload_api.
for _name in dir(DatasetSubmissionApiTests):
    if _name.startswith("test_") and _name not in ReviewRoundTests.__dict__:
        setattr(ReviewRoundTests, _name, None)
del DatasetSubmissionApiTests
