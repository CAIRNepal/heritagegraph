"""Client IP detection must not be spoofable through X-Forwarded-For.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.test_client_ip
"""

from apps.heritage_data.client_ip import get_client_ip
from django.test import SimpleTestCase, override_settings


class _Req:
    def __init__(self, remote="10.0.0.1", xff=None):
        self.META = {"REMOTE_ADDR": remote}
        if xff is not None:
            self.META["HTTP_X_FORWARDED_FOR"] = xff


class ClientIpTests(SimpleTestCase):
    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 0})
    def test_no_proxies_ignores_the_header(self):
        self.assertEqual(get_client_ip(_Req(xff="1.2.3.4")), "10.0.0.1")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 1})
    def test_one_proxy_takes_the_entry_the_proxy_appended(self):
        # The client pre-filled "6.6.6.6"; Traefik appended the real peer.
        req = _Req(xff="6.6.6.6, 198.51.100.7")
        self.assertEqual(get_client_ip(req), "198.51.100.7")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 1})
    def test_a_fake_prefix_cannot_change_the_identity(self):
        a = get_client_ip(_Req(xff="1.1.1.1, 198.51.100.7"))
        b = get_client_ip(_Req(xff="2.2.2.2, 198.51.100.7"))
        self.assertEqual(a, b)

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 2})
    def test_two_proxies_skip_the_inner_hop(self):
        req = _Req(xff="6.6.6.6, 198.51.100.7, 172.16.0.5")
        self.assertEqual(get_client_ip(req), "198.51.100.7")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 3})
    def test_never_reads_past_the_start_of_the_header(self):
        self.assertEqual(get_client_ip(_Req(xff="198.51.100.7")), "198.51.100.7")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 1})
    def test_missing_header_falls_back_to_remote_addr(self):
        self.assertEqual(get_client_ip(_Req()), "10.0.0.1")
