"""Read-only helpers behind the contributor aids.

Nothing here writes, and nothing widens who may see what: record lookups start
from the public catalogue gate, wrappers are filtered through
``scope_entities_for_user`` and every "own work" query is scoped to the caller.
Each function runs a fixed number of queries per record kind.
"""

from __future__ import annotations

import math
from typing import Any

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import HeritageAssertion
from django.contrib.contenttypes.models import ContentType
from django.db.models import Max, Q
from django.utils import timezone

from .permissions import scope_entities_for_user

MAX_REFS = 50
MAX_NEARBY = 200
MAX_STATEMENT_PAGES = 10
MAX_USED = 100
# Half-width, in degrees, of the box searched around a rounded position. The
# position arrives rounded to one decimal (about 11 km), so the box reaches at
# least 15 km in every direction from where the phone really is.
NEARBY_HALF_BOX = 0.2


def _ct(kind) -> ContentType:
    return ContentType.objects.get_for_model(kind.model, for_concrete_model=True)


def _may_edit(user, contributor: str | None) -> bool:
    """Mirror of ``CidocObjectEditPermission``; the API stays the authority."""
    if user.is_superuser or user.is_staff:
        return True
    if not contributor:
        return False
    if contributor.startswith("qr:"):
        role = getattr(user, "reviewer_role", None)
        return bool(role and role.is_active)
    return contributor == user.username


def record_access(user, refs: list[str]) -> dict[str, dict[str, Any]]:
    """What the caller can do with each published record in ``refs``.

    ``entity_id`` is the accepted review wrapper, which a review flag and a fork
    both need; many imported records have none. Unpublished or unknown refs are
    left out.
    """
    from .models import CulturalEntity

    wanted: dict[str, dict[int, str]] = {}
    for ref in refs[:MAX_REFS]:
        match = cat.LOCAL_REF_RE.match(ref)
        if match and match.group(1) in cat.KIND_BY_KEY:
            wanted.setdefault(match.group(1), {})[int(match.group(2))] = ref
        elif cat.QID_RE.match(ref):
            found = cat.resolve(ref)
            if found:
                wanted.setdefault(found[0].key, {})[found[1].pk] = ref

    out: dict[str, dict[str, Any]] = {}
    for key, by_pk in wanted.items():
        kind = cat.KIND_BY_KEY[key]
        rows = {
            pk: (name, contributor)
            for pk, name, contributor in cat.published(kind)
            .filter(pk__in=by_pk)
            .values_list("pk", "name", "contributor")
        }
        wrappers = dict(
            scope_entities_for_user(
                CulturalEntity.objects.filter(
                    cidoc_content_type=_ct(kind),
                    cidoc_object_id__in=rows,
                    status="accepted",
                ),
                user,
            )
            .order_by("created_at")
            .values_list("cidoc_object_id", "entity_id")
        )
        for pk, (name, contributor) in rows.items():
            entity_id = wrappers.get(pk)
            out[by_pk[pk]] = {
                "kind": key,
                "pk": pk,
                "name": name,
                "can_edit": _may_edit(user, contributor),
                "entity_id": str(entity_id) if entity_id else None,
            }
    return out


def places_near(lat: float, lng: float) -> list[dict[str, Any]]:
    """Published records with coordinates in a box around a rounded position."""
    from apps.cidoc_data.serializers import _stored_point_to_latlng

    lat, lng = round(lat, 1), round(lng, 1)
    found = []
    for kind in cat.KINDS:
        if not any(f.name == "point" for f in kind.model._meta.fields):
            continue
        rows = (
            cat.published(kind)
            .exclude(point__isnull=True)
            .exclude(point="")
            .values_list("pk", "name", "point")
        )
        for pk, name, point in rows.iterator():
            y, x = _stored_point_to_latlng(point)
            if (
                y is None
                or abs(y - lat) > NEARBY_HALF_BOX
                or abs(x - lng) > NEARBY_HALF_BOX
            ):
                continue
            found.append(
                {
                    "ref": f"hg-{kind.key}-{pk}",
                    "kind": kind.key,
                    "pk": pk,
                    "name": name,
                    "lat": y,
                    "lng": x,
                }
            )
    found.sort(key=lambda r: math.hypot(r["lat"] - lat, r["lng"] - lng))
    return found[:MAX_NEARBY]


def statement(user) -> dict[str, Any]:
    """The caller's own published work, as shown by "My contributions"."""
    from .models import Activity
    from .my_work import MAX_LIMIT, page_my_work

    items: list[dict[str, Any]] = []
    for number in range(MAX_STATEMENT_PAGES):
        page = page_my_work(
            user, limit=MAX_LIMIT, offset=number * MAX_LIMIT, stages={"published"}
        )
        items += page["results"]
        if len(items) >= page["count"]:
            break

    accepted = dict(
        Activity.objects.filter(
            entity_id__in=[i["id"] for i in items if i["kind"] == "entity"],
            activity_type="accepted",
        )
        .values("entity_id")
        .annotate(at=Max("created_at"))
        .values_list("entity_id", "at")
    )
    accepted = {str(k): v for k, v in accepted.items()}
    profile_name = f"{user.first_name} {user.last_name}".strip()
    return {
        "holder": profile_name or user.username,
        "username": user.username,
        "generated_at": timezone.now(),
        "truncated": len(items) < page["count"],
        "items": [
            {
                "kind": i["kind"],
                "id": i["id"],
                "ref": i["ref"],
                "title": i["title"],
                "sentence": i["sentence"],
                "submitted_at": i["submitted_at"],
                # Only a review wrapper records when it was accepted. Other
                # kinds get no date rather than a guessed one.
                "published_at": accepted.get(i["id"]),
                "path": i["links"].get("live") or i["links"].get("detail"),
            }
            for i in items
        ],
    }


def where_used(user) -> dict[str, Any]:
    """Published records and stories that rest on the caller's contributions.

    Only stored links are followed: accepted assertions that cite a source the
    caller registered or that point at a record the caller added, and published
    stories told about either kind of record.
    """
    from apps.stories.models import Story

    from .models import CulturalEntity

    mine_by_ct: dict[int, set[int]] = {}
    for ct_id, pk in CulturalEntity.objects.filter(
        contributor=user, status="accepted", cidoc_object_id__isnull=False
    ).values_list("cidoc_content_type_id", "cidoc_object_id")[: MAX_USED * 5]:
        mine_by_ct.setdefault(ct_id, set()).add(pk)

    kinds = {_ct(k).pk: k for k in cat.KINDS}
    cites = Q(source__contributed_by=user)
    points_at = Q(pk__in=[])
    for ct_id, pks in mine_by_ct.items():
        points_at |= Q(object_content_type_id=ct_id, object_object_id__in=pks)
    links = list(
        HeritageAssertion.objects.filter(
            cites | points_at,
            reconciliation_status="accepted",
            content_type_id__in=kinds,
        )
        .values_list(
            "content_type_id", "object_id", "source__contributed_by", "source__name"
        )
        .order_by("content_type_id", "object_id")[: MAX_USED * 5]
    )

    wanted: dict[int, set[int]] = {
        ct: set(pks) for ct, pks in mine_by_ct.items() if ct in kinds
    }
    for ct_id, pk, *_ in links:
        wanted.setdefault(ct_id, set()).add(pk)

    published: dict[tuple[int, int], dict[str, Any]] = {}
    for ct_id, pks in wanted.items():
        kind = kinds[ct_id]
        rows = list(cat.published(kind).filter(pk__in=pks).values_list("pk", "name"))
        qids = cat.qids_for(kind.model, [pk for pk, _ in rows])
        for pk, name in rows:
            published[(ct_id, pk)] = {
                "ref": f"hg-{kind.key}-{pk}",
                "public_ref": cat.public_id(kind, pk, qids.get(str(pk))),
                "name": name,
                "path": f"/knowledge/{kind.key}/view/{pk}",
            }

    records: dict[str, dict[str, Any]] = {}
    for ct_id, pk, source_owner, source_name in links:
        row = published.get((ct_id, pk))
        # A record you added yourself is your work, not a use of it.
        if row is None or pk in mine_by_ct.get(ct_id, ()):
            continue
        entry = records.setdefault(
            row["ref"], {**row, "sources": [], "links_to_yours": False}
        )
        if source_owner == user.id:
            if source_name not in entry["sources"]:
                entry["sources"].append(source_name)
        else:
            entry["links_to_yours"] = True

    refs: dict[str, str] = {}
    for row in published.values():
        refs[row["ref"]] = refs[row["public_ref"]] = row["name"]
    stories = [
        {"slug": slug, "title": label, "path": f"/stories/{slug}"}
        for slug, label in Story.objects.filter(
            status="published", subject_ref__in=refs
        )
        .order_by("-created_at")
        .values_list("slug", "subject_label")[:MAX_USED]
    ]
    return {
        "records": list(records.values())[:MAX_USED],
        "stories": stories,
    }
