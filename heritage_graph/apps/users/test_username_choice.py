"""New users choose their username; existing users are untouched.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.users.test_username_choice
"""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()
URL = "/user/username/"
CHECK = "/user/username/check/"


class UsernameChoiceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="jane.doe@example.com")
        self.client.force_authenticate(self.user)

    def test_new_user_gets_a_provisional_username_and_is_not_chosen(self):
        self.assertEqual(self.user.username, "jane.doe")
        self.assertFalse(self.user.username_chosen)
        body = self.client.get(URL).json()
        self.assertEqual(body["username"], "jane.doe")
        self.assertFalse(body["username_chosen"])

    def test_choosing_a_username_saves_it_and_marks_it_chosen(self):
        r = self.client.patch(URL, {"username": "Jane_D"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.username, "jane_d")
        self.assertTrue(self.user.username_chosen)

    def test_keeping_the_suggested_username_marks_it_chosen(self):
        # "jane.doe" has a dot, which today's rules reject for NEW names, but
        # keeping your own current name must always work.
        r = self.client.patch(URL, {"username": "jane.doe"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.username, "jane.doe")
        self.assertTrue(self.user.username_chosen)

    def test_taken_username_is_rejected_case_insensitively(self):
        User.objects.create_user(email="o@example.com", username="taken_name")
        r = self.client.patch(URL, {"username": "TAKEN_name"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("taken", str(r.json()).lower())
        self.user.refresh_from_db()
        self.assertFalse(self.user.username_chosen)

    def test_invalid_and_reserved_usernames_are_rejected(self):
        for bad in ["ab", "has space", "x" * 31, "admin", "bad!char"]:
            r = self.client.patch(URL, {"username": bad}, format="json")
            self.assertEqual(r.status_code, 400, bad)

    def test_availability_check(self):
        User.objects.create_user(email="o@example.com", username="taken_name")
        free = self.client.get(CHECK, {"username": "fresh_name"}).json()
        self.assertTrue(free["available"])
        taken = self.client.get(CHECK, {"username": "Taken_Name"}).json()
        self.assertFalse(taken["available"])
        self.assertEqual(taken["reason"], "Username already taken.")
        mine = self.client.get(CHECK, {"username": "jane.doe"}).json()
        self.assertTrue(mine["available"], "your own current name is always free")

    def test_check_requires_login(self):
        r = APIClient().get(CHECK, {"username": "x_y_z"})
        self.assertIn(r.status_code, (401, 403))

    def test_provisional_names_never_collide_case_insensitively(self):
        User.objects.create_user(email="a@one.com")
        second = User.objects.create_user(email="A@two.com")
        self.assertNotEqual(second.username.lower(), "a")
