"""OpenAPI scoping and shared shapes for the public, anonymous read API.

The schema served at /schema/public/ advertises only the public endpoints: discovery,
search, featured, related and read-only record retrieval. Curator/contribute
endpoints stay out of the published contract.
"""

import re

from drf_spectacular.utils import OpenApiParameter, inline_serializer
from rest_framework import serializers

CIDOC_PREFIX = "/api/v1/cidoc/"
PUBLIC_FUNCTION_PATHS = frozenset(
    f"{CIDOC_PREFIX}{name}/"
    for name in (
        "discovery",
        "search",
        "featured",
        "related",
        "public/records",
        "public/records/{ref}",
        "public/records/{ref}/relations",
        "public/records/{ref}/versions",
        "public/records/{ref}/versions/{number}",
    )
)
CATEGORY_KEYS = ["monuments", "festivals", "deities", "persons", "guthis", "rituals"]
PUBLIC_RECORD_RE = re.compile(
    "^" + re.escape(CIDOC_PREFIX) + "(" + "|".join(CATEGORY_KEYS) + r")/\{[^/}]+\}/$"
)


def public_endpoints_only(endpoints):
    """Spectacular preprocessing hook: keep public GET endpoints only."""
    return [
        (path, path_regex, method, callback)
        for path, path_regex, method, callback in endpoints
        if method == "GET"
        and (path in PUBLIC_FUNCTION_PATHS or PUBLIC_RECORD_RE.match(path))
    ]


TYPE_PARAM_DOC = "Category key: " + ", ".join(CATEGORY_KEYS) + "."


def _type_param(doc):
    return OpenApiParameter(
        "type", str, OpenApiParameter.QUERY, description=doc, enum=CATEGORY_KEYS
    )


DISCOVERY_PARAMS = [
    _type_param(TYPE_PARAM_DOC + " Default: persons."),
    OpenApiParameter("q", str, OpenApiParameter.QUERY, description="Optional text search."),
    OpenApiParameter(
        "page",
        int,
        OpenApiParameter.QUERY,
        description="1-based page. Values below 1 become 1; past the end returns no results.",
    ),
    OpenApiParameter(
        "page_size",
        int,
        OpenApiParameter.QUERY,
        description="Rows per page. Default 100, maximum 100.",
    ),
]

FEATURED_PARAMS = [
    _type_param(TYPE_PARAM_DOC + " Optional; default is all categories."),
    OpenApiParameter(
        "limit",
        int,
        OpenApiParameter.QUERY,
        description="Maximum rows. Default 6, maximum 24.",
    ),
]

SEARCH_PARAMS = [
    OpenApiParameter(
        "q",
        str,
        OpenApiParameter.QUERY,
        required=True,
        description="Search text. Missing or empty returns 400.",
    ),
]

RELATED_PARAMS = [
    OpenApiParameter(
        "domain",
        str,
        OpenApiParameter.QUERY,
        required=True,
        description="Ontology key of the record being viewed (e.g. deity, person).",
    ),
    OpenApiParameter(
        "id",
        str,
        OpenApiParameter.QUERY,
        required=True,
        description="Primary key of that record.",
    ),
    OpenApiParameter(
        "group",
        str,
        OpenApiParameter.QUERY,
        description="Optional ontology key of the referring type; returns that group only.",
    ),
    OpenApiParameter("page", int, OpenApiParameter.QUERY, description="Page per group. Default 1."),
    OpenApiParameter(
        "page_size",
        int,
        OpenApiParameter.QUERY,
        description="Items per group. Default 10, maximum 50.",
    ),
]

_RECORD_ROW_FIELDS = (
    "PublicRecordRow",
    {
        "id": serializers.CharField(),
        "resource": serializers.ChoiceField(choices=CATEGORY_KEYS),
        "type": serializers.CharField(help_text="Model class name."),
        "name": serializers.CharField(),
        "summary": serializers.CharField(),
        "location_hint": serializers.CharField(),
        "cultural_entity_id": serializers.CharField(allow_null=True),
        "status": serializers.CharField(),
        "is_published": serializers.BooleanField(),
        "has_media": serializers.BooleanField(),
    },
)

PublicDiscoveryResponse = inline_serializer(
    "PublicDiscoveryResponse",
    {
        "q": serializers.CharField(),
        "type": serializers.ChoiceField(choices=CATEGORY_KEYS),
        "counts": serializers.DictField(
            child=serializers.IntegerField(),
            help_text="Match count per category key, for the current q.",
        ),
        "results": inline_serializer(*_RECORD_ROW_FIELDS, many=True),
        "page": serializers.IntegerField(),
        "page_size": serializers.IntegerField(),
        "total": serializers.IntegerField(),
        "total_pages": serializers.IntegerField(),
        "next": serializers.URLField(allow_null=True),
        "previous": serializers.URLField(allow_null=True),
    },
)

PublicFeaturedResponse = inline_serializer(
    "PublicFeaturedResponse",
    {
        "type": serializers.CharField(
            allow_blank=True, help_text="Empty string when no category was requested."
        ),
        "limit": serializers.IntegerField(),
        "results": inline_serializer(*_RECORD_ROW_FIELDS, many=True),
    },
)

_RELATED_ROW = (
    "PublicRelatedRow",
    {
        "id": serializers.CharField(),
        "domain_key": serializers.CharField(),
        "name": serializers.CharField(),
        "summary": serializers.CharField(),
        "display_type": serializers.CharField(),
    },
)

_RELATED_GROUP = (
    "PublicRelatedGroup",
    {
        "domain_key": serializers.CharField(),
        "display_type": serializers.CharField(),
        "count": serializers.IntegerField(),
        "page": serializers.IntegerField(),
        "page_size": serializers.IntegerField(),
        "has_more": serializers.BooleanField(),
        "results": inline_serializer(*_RELATED_ROW, many=True),
    },
)

PublicRelatedResponse = inline_serializer(
    "PublicRelatedResponse",
    {
        "domain": serializers.CharField(),
        "entity_id": serializers.CharField(),
        "page": serializers.IntegerField(),
        "page_size": serializers.IntegerField(),
        "group": serializers.CharField(allow_null=True),
        "total_related": serializers.IntegerField(),
        "groups": inline_serializer(*_RELATED_GROUP, many=True),
    },
)

PublicError = inline_serializer("PublicError", {"error": serializers.CharField()})
