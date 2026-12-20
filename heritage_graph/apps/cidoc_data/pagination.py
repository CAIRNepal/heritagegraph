"""DRF pagination tuned for knowledge tables."""

from rest_framework.pagination import LimitOffsetPagination


class HeritageLimitOffsetPagination(LimitOffsetPagination):
    default_limit = 20
    max_limit = 100


class OptInLimitOffsetPagination(HeritageLimitOffsetPagination):
    """Paginate only when the request carries ``limit`` or ``offset``.

    Without either parameter the view returns a plain array, so clients written
    before pagination was added keep working.
    """

    def paginate_queryset(self, queryset, request, view=None):
        if self.limit_query_param not in request.query_params and (
            self.offset_query_param not in request.query_params
        ):
            return None
        return super().paginate_queryset(queryset, request, view)
