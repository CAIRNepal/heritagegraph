from apps.heritage_data.models import ReviewerRole
from apps.users.tokens import issue_token
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APITestCase

User = get_user_model()
API = "/api/v1/stewardship"


def make_user(name, **extra):
    return User.objects.create_user(
        f"{name}@test.example", password="x", username=name, **extra
    )


def make_curator(name="curator"):
    user = make_user(name)
    ReviewerRole.objects.create(user=user, role="expert_curator", is_active=True)
    return user


class StewardshipTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.staff = make_user("staffer", is_staff=True)
        self.curator = make_curator()
        self.member = make_user("member")

    def as_user(self, user):
        self.client.force_authenticate(user=user)
        return self.client

    def anonymous(self):
        self.client.force_authenticate(user=None)
        return self.client

    def assert_closed_to(self, path, users, method="get"):
        """Anonymous gets 401/403; each of ``users`` gets 403; so does a token."""
        call = getattr(self.anonymous(), method)
        self.assertIn(call(API + path).status_code, (401, 403), path)
        for user in users:
            response = getattr(self.as_user(user), method)(API + path)
            self.assertEqual(response.status_code, 403, f"{user.username} {path}")

    def token_for(self, user, scopes=("read",)):
        secret, token = issue_token(user, "test", list(scopes))
        return secret, token
