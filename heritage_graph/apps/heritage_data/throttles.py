"""Scoped API throttles for contributor project endpoints."""

from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class ProjectCreateThrottle(UserRateThrottle):
    scope = "project_create"


class ProjectAssetUploadThrottle(UserRateThrottle):
    scope = "project_asset_upload"


class TokenObtainThrottle(AnonRateThrottle):
    scope = "token_obtain"


class TokenRefreshThrottle(AnonRateThrottle):
    scope = "token_obtain"


class RegisterThrottle(AnonRateThrottle):
    scope = "register"


class DevLoginThrottle(AnonRateThrottle):
    scope = "dev_login"


#: Header the landing site's server sends with its own reads.
TRUSTED_SERVER_HEADER = "HTTP_X_HERITAGEGRAPH_SERVER_KEY"


def landing_server_key() -> str:
    from django.conf import settings

    return (getattr(settings, "LANDING_SERVER_KEY", "") or "").strip()


def is_trusted_server(request) -> bool:
    """The request carries the server-only landing key (constant-time check)."""
    import hmac

    expected = landing_server_key()
    supplied = (request.META.get(TRUSTED_SERVER_HEADER) or "").strip()
    return bool(
        expected
        and supplied
        and hmac.compare_digest(expected.encode(), supplied.encode())
    )


class AnonOrTrustedServerRateThrottle(AnonRateThrottle):
    """The default anonymous throttle, with one budget for the landing server.

    Every page the public landing site renders reads the catalog from its own
    server, so all of those reads arrive from one IP and used to share that
    IP's 120/min anonymous budget: a crawler on the landing could exhaust it
    and break the site for everyone. With the shared ``LANDING_SERVER_KEY``
    those reads get the ``trusted_server`` scope instead, one bucket for the
    server. Every other anonymous caller is unchanged (per-IP ``anon``).
    """

    def allow_request(self, request, view):
        if is_trusted_server(request):
            self.scope = "trusted_server"
            self.rate = self.get_rate()
            self.num_requests, self.duration = self.parse_rate(self.rate)
        return super().allow_request(request, view)

    def get_cache_key(self, request, view):
        if self.scope == "trusted_server":
            return self.cache_format % {"scope": self.scope, "ident": "landing"}
        return super().get_cache_key(request, view)


class CatalogFacetThrottle(AnonRateThrottle):
    """A tighter budget for catalog reads that ask for facets or map points,
    which cost far more than a page of records. The landing server is left to
    its own budget.

    Off without ``LANDING_SERVER_KEY``: the landing server cannot be told from
    anyone else then, and all its visitors would share one IP's budget.
    """

    scope = "catalog_facets"

    def allow_request(self, request, view):
        wanted = any(
            (request.GET.get(name) or "").lower() in ("1", "true", "yes")
            for name in ("facets", "map")
        )
        if not wanted or not landing_server_key() or is_trusted_server(request):
            return True
        return super().allow_request(request, view)
