"""Stewardship API. Permission classes decide access; services enforce rules."""

from datetime import date

from apps.heritage_data.models import Organization
from apps.users import tokens
from apps.users.models import ApiToken
from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import LimitOffsetPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from . import records, services
from . import serializers as s
from .models import (
    AdminAction,
    AnonymisationRequest,
    CommunityAuthority,
    ConsentCheck,
    RecordHide,
    TakedownReport,
)
from .permissions import IsAccountAdmin, IsSignedInPerson, IsSteward

User = get_user_model()


class Paginator(LimitOffsetPagination):
    default_limit = 20
    max_limit = 100


class ReportThrottle(SimpleRateThrottle):
    """Reports per caller, signed in or not."""

    scope = "takedown_report"
    rate = "5/hour"

    def get_cache_key(self, request, view):
        user = request.user
        ident = user.pk if user and user.is_authenticated else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


def _valid(serializer_class, request, **kwargs):
    serializer = serializer_class(data=request.data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class StewardshipViewSet(viewsets.ViewSet):
    paginator_class = Paginator

    def page(self, rows, build):
        """Paginate ``rows`` and build the payload for one page at once."""
        paginator = self.paginator_class()
        window = paginator.paginate_queryset(rows, self.request, view=self)
        return paginator.get_paginated_response(build(list(window)))


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class ActionLogViewSet(StewardshipViewSet):
    permission_classes = [IsSteward]

    def list(self, request):
        rows = AdminAction.objects.all()
        if not request.user.is_staff:
            rows = rows.exclude(category__in=AdminAction.STAFF_ONLY)
        category = request.query_params.get("category")
        if category:
            rows = rows.filter(category=category)
        term = (request.query_params.get("q") or "").strip()
        if term:
            ids = [
                str(pk)
                for pk in User.objects.filter(username__icontains=term).values_list(
                    "pk", flat=True
                )[:50]
            ]
            rows = rows.filter(
                Q(target_label__icontains=term)
                | Q(reason__icontains=term)
                | Q(target_type="user", target_id__in=ids)
                | Q(actor_id__in=ids)
            )

        def build(window):
            names = services.people(
                [r.actor_id for r in window]
                + [r.target_id for r in window if r.target_type == "user"]
            )
            return [
                {
                    "id": str(r.pk),
                    "action": r.action,
                    "category": r.category,
                    "actor": names.get(str(r.actor_id)) if r.actor_id else None,
                    "anonymous": r.actor_id is None,
                    "target_type": r.target_type,
                    "target": names.get(r.target_id)
                    if r.target_type == "user"
                    else r.target_label,
                    "reason": r.reason,
                    "details": r.details,
                    "created_at": r.created_at,
                }
                for r in window
            ]

        return self.page(rows, build)


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class AccountViewSet(StewardshipViewSet):
    permission_classes = [IsAccountAdmin]

    def list(self, request):
        rows = User.objects.order_by("username")
        if request.query_params.get("state") == "suspended":
            rows = rows.filter(is_active=False)
        elif request.query_params.get("state") == "active":
            rows = rows.filter(is_active=True)
        term = (request.query_params.get("q") or "").strip()
        if term:
            rows = rows.filter(Q(username__icontains=term) | Q(email__icontains=term))

        def build(window):
            ids = [u.pk for u in window]
            live = dict(
                ApiToken.objects.filter(user_id__in=ids, revoked_at__isnull=True)
                .values_list("user_id")
                .annotate(n=Count("pk"))
            )
            reasons = {}
            for entry in AdminAction.objects.filter(
                action="account_suspended", target_id__in=[str(i) for i in ids]
            ):  # newest first
                reasons.setdefault(entry.target_id, entry)
            return [
                {
                    "id": str(u.pk),
                    "username": u.username,
                    "email": u.email,
                    "is_active": u.is_active,
                    "is_staff": u.is_staff,
                    "is_superuser": u.is_superuser,
                    "is_self": u.pk == request.user.pk,
                    "live_tokens": live.get(u.pk, 0),
                    "suspension": None
                    if u.is_active or str(u.pk) not in reasons
                    else {
                        "reason": reasons[str(u.pk)].reason,
                        "at": reasons[str(u.pk)].created_at,
                    },
                }
                for u in window
            ]

        return self.page(rows, build)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        target = get_object_or_404(User, pk=pk)
        revoked = services.suspend(
            request.user, target, _valid(s.ReasonSerializer, request)["reason"]
        )
        return Response({"is_active": False, "tokens_revoked": revoked})

    @action(detail=True, methods=["post"])
    def reinstate(self, request, pk=None):
        target = get_object_or_404(User, pk=pk)
        services.reinstate(
            request.user, target, _valid(s.ReasonSerializer, request)["reason"]
        )
        return Response({"is_active": True})


def _report_payload(reports):
    found = records.summaries((r.record_type, r.record_id) for r in reports)
    hides = {
        (h.record_type, h.record_id): h
        for h in RecordHide.objects.filter(
            restored_at__isnull=True, record_id__in=[r.record_id for r in reports]
        )
    }
    names = services.people(
        [r.triaged_by_id for r in reports] + [r.reporter_id for r in reports]
    )
    out = []
    for r in reports:
        hidden = hides.get((r.record_type, r.record_id))
        out.append(
            {
                "id": str(r.pk),
                "record": found.get((r.record_type, r.record_id)),
                "record_label": r.record_label,
                "type_label": records.type_label(r.record_type),
                "concern": r.concern,
                "explanation": r.explanation,
                "contact": r.contact,
                "reporter": names.get(str(r.reporter_id)),
                "status": r.status,
                "triage_note": r.triage_note,
                "triaged_by": names.get(str(r.triaged_by_id)),
                "triaged_at": r.triaged_at,
                "created_at": r.created_at,
                "hide_id": str(hidden.pk) if hidden else None,
            }
        )
    return out


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class TakedownReportViewSet(StewardshipViewSet):
    """Anyone may file; only stewards may read, so contacts stay with them."""

    def get_permissions(self):
        return [AllowAny()] if self.action == "create" else [IsSteward()]

    def get_throttles(self):
        return (
            [ReportThrottle()] if self.action == "create" else super().get_throttles()
        )

    def create(self, request):
        data = _valid(s.ReportCreateSerializer, request)
        report = services.file_report(
            request.user,
            data["record"],
            concern=data["concern"],
            explanation=data["explanation"],
            contact=data["contact"],
        )
        return Response({"id": str(report.pk), "status": report.status}, status=201)

    def list(self, request):
        rows = TakedownReport.objects.all()
        status = request.query_params.get("status")
        if status:
            rows = rows.filter(status=status)
        paginator = self.paginator_class()
        window = list(paginator.paginate_queryset(rows, request, view=self))
        response = paginator.get_paginated_response(_report_payload(window))
        response.data["status_counts"] = dict(
            TakedownReport.objects.values_list("status")
            .annotate(n=Count("pk"))
            .order_by()
        )
        return response

    @action(detail=True, methods=["post"])
    def triage(self, request, pk=None):
        report = get_object_or_404(TakedownReport, pk=pk)
        data = _valid(s.TriageSerializer, request)
        services.triage(request.user, report, data["status"], data["note"])
        return Response(_report_payload([report])[0])

    @action(detail=True, methods=["post"])
    def hide(self, request, pk=None):
        report = get_object_or_404(TakedownReport, pk=pk)
        services.hide(
            request.user,
            report.record_type,
            report.record_id,
            _valid(s.ReasonSerializer, request)["reason"],
            report=report,
        )
        report.refresh_from_db()
        return Response(_report_payload([report])[0])


def _hide_payload(rows):
    names = services.people(
        [h.hidden_by_id for h in rows] + [h.restored_by_id for h in rows]
    )
    return [
        {
            "id": str(h.pk),
            "record_type": h.record_type,
            "record_id": h.record_id,
            "record_label": h.record_label,
            "type_label": records.type_label(h.record_type),
            "reason": h.reason,
            "hidden_by": names.get(str(h.hidden_by_id)),
            "created_at": h.created_at,
            "restored_at": h.restored_at,
            "restored_by": names.get(str(h.restored_by_id)),
            "restore_reason": h.restore_reason,
        }
        for h in rows
    ]


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class RecordHideViewSet(StewardshipViewSet):
    permission_classes = [IsSteward]

    def list(self, request):
        rows = RecordHide.objects.all()
        if request.query_params.get("state") != "all":
            rows = rows.filter(restored_at__isnull=True)
        return self.page(rows, _hide_payload)

    def create(self, request):
        data = _valid(s.HideSerializer, request)
        row = services.hide(
            request.user, data["record_type"], data["record_id"], data["reason"]
        )
        return Response(_hide_payload([row])[0], status=201)

    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        row = get_object_or_404(RecordHide, pk=pk)
        row = services.restore(
            request.user, row, _valid(s.ReasonSerializer, request)["reason"]
        )
        return Response(_hide_payload([row])[0])


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class RecordViewSet(StewardshipViewSet):
    """Records by access tier and care label."""

    permission_classes = [IsSteward]
    lookup_value_regex = r"[a-z]+\.\d+"

    def list(self, request):
        params = request.query_params
        tier = params.get("tier") or "restricted_any"
        care = params.get("care") or ""
        term = (params.get("q") or "").strip()
        models = records.record_models()
        if params.get("type"):
            if params["type"] not in models:
                raise ValidationError({"type": "Unknown record type."})
            models = {params["type"]: models[params["type"]]}
        paginator = self.paginator_class()
        limit = paginator.get_limit(request)
        offset = paginator.get_offset(request)
        total, results = 0, []
        for key in sorted(models):
            rows = models[key].objects.order_by("pk")
            if tier == "restricted_any":
                # Everything that needs a second look: off the public tier or labelled.
                rows = rows.filter(~Q(access_tier="public") | ~Q(care_labels=[]))
            elif tier != "all":
                rows = rows.filter(access_tier=tier)
            if care == "any":
                rows = rows.exclude(care_labels=[])
            elif care == "none":
                rows = rows.filter(care_labels=[])
            elif care:
                rows = rows.filter(care_labels__icontains=care)
            if term:
                fields = {f.name for f in models[key]._meta.concrete_fields}
                match = Q(title__icontains=term)
                if "name" in fields:
                    match |= Q(name__icontains=term)
                rows = rows.filter(match)
            count = rows.count()
            start = max(offset - total, 0)
            if start < count and len(results) < limit:
                results += [
                    records.summary(o, key)
                    for o in rows[start : start + limit - len(results)]
                ]
            total += count
        hidden = {
            (h.record_type, h.record_id)
            for h in RecordHide.objects.filter(
                restored_at__isnull=True,
                record_id__in=[r["record_id"] for r in results],
            )
        }
        for row in results:
            row["hidden"] = (row["record_type"], row["record_id"]) in hidden
        return Response(
            {
                "count": total,
                "results": results,
                "types": [
                    {"value": k, "label": records.type_label(k)}
                    for k in sorted(records.record_models())
                ],
            }
        )

    @action(detail=True, methods=["post"])
    def access(self, request, pk=None):
        record_type, _, record_id = pk.partition(".")
        data = _valid(s.AccessSerializer, request)
        obj = services.change_access(
            request.user,
            record_type,
            record_id,
            access_tier=data["access_tier"],
            care_labels=data["care_labels"],
            reason=data["reason"],
        )
        return Response(records.summary(obj))


def _anonymisation_payload(rows):
    users = {
        str(u.pk): u for u in User.objects.filter(pk__in=[r.user_id for r in rows])
    }
    out = s.AnonymisationSerializer(rows, many=True).data
    for item in out:
        user = users.get(str(item["user_id"]))
        item["username"] = user.username if user else None
    return out


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class AnonymisationViewSet(StewardshipViewSet):
    """A person asks for their own account; staff carry it out."""

    def get_permissions(self):
        return [IsSignedInPerson()] if self.action == "mine" else [IsAccountAdmin()]

    def list(self, request):
        rows = AnonymisationRequest.objects.all()
        status = request.query_params.get("status")
        if status:
            rows = rows.filter(status=status)
        return self.page(rows, _anonymisation_payload)

    @action(detail=False, methods=["get", "post", "delete"])
    def mine(self, request):
        if request.method == "POST":
            data = _valid(s.AnonymisationCreateSerializer, request)
            row = services.request_anonymisation(request.user, **data)
            return Response(s.AnonymisationSerializer(row).data, status=201)
        if request.method == "DELETE":
            services.cancel_anonymisation(request.user)
            return Response(status=204)
        row = AnonymisationRequest.objects.filter(
            user_id=request.user.pk, status="pending"
        ).first()
        return Response(
            {"pending": s.AnonymisationSerializer(row).data if row else None}
        )

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        row = get_object_or_404(AnonymisationRequest, pk=pk)
        return Response(services.preview_anonymisation(request.user, row))

    @action(detail=True, methods=["post"])
    def execute(self, request, pk=None):
        row = get_object_or_404(AnonymisationRequest, pk=pk)
        pseudonym = services.execute_anonymisation(
            request.user, row, str(request.data.get("confirm_username") or "")
        )
        return Response({"username": pseudonym})


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class ApiTokenOversightViewSet(StewardshipViewSet):
    """Who holds tokens. The token, its hash and its ending are never sent."""

    permission_classes = [IsAccountAdmin]

    def list(self, request):
        rows = ApiToken.objects.select_related("user").order_by("-created_at")
        state = request.query_params.get("state")
        if state == "live":
            rows = rows.filter(revoked_at__isnull=True)
        elif state == "revoked":
            rows = rows.filter(revoked_at__isnull=False)
        term = (request.query_params.get("q") or "").strip()
        if term:
            rows = rows.filter(
                Q(user__username__icontains=term)
                | Q(user__email__icontains=term)
                | Q(name__icontains=term)
            )

        def build(window):
            return [
                {
                    "id": str(t.pk),
                    "name": t.name,
                    "owner": {
                        "id": str(t.user_id),
                        "username": t.user.username,
                        "email": t.user.email,
                    },
                    "scopes": t.scopes,
                    "created_at": t.created_at,
                    "last_used_at": t.last_used_at,
                    "expires_at": t.expires_at,
                    "revoked_at": t.revoked_at,
                    "usable": tokens.is_usable(t),
                }
                for t in window
            ]

        return self.page(rows, build)

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        token = services.revoke_token(
            request.user, pk, _valid(s.ReasonSerializer, request)["reason"]
        )
        return Response({"id": str(token.pk), "revoked_at": token.revoked_at})


@extend_schema(responses=OpenApiTypes.OBJECT)
class SignInFailureViewSet(StewardshipViewSet):
    permission_classes = [IsAccountAdmin]

    def list(self, request):
        try:
            days = int(request.query_params.get("days") or 7)
        except ValueError:
            days = 7
        return Response(services.sign_in_failures(min(max(days, 1), 30)))


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class OrganisationViewSet(StewardshipViewSet):
    permission_classes = [IsAccountAdmin]

    def list(self, request):
        rows = (
            Organization.objects.select_related("owner")
            .annotate(members_total=Count("members"))
            .order_by("name")
        )
        verified = request.query_params.get("verified")
        if verified in ("true", "false"):
            rows = rows.filter(is_verified=verified == "true")
        term = (request.query_params.get("q") or "").strip()
        if term:
            rows = rows.filter(Q(name__icontains=term) | Q(short_name__icontains=term))

        def build(window):
            return [
                {
                    "id": str(o.pk),
                    "name": o.name,
                    "description": o.description,
                    "country": o.country,
                    "website": o.website or "",
                    "owner": o.owner.username if o.owner else None,
                    "members": o.members_total,
                    "is_verified": o.is_verified,
                }
                for o in window
            ]

        return self.page(rows, build)

    @action(detail=True, methods=["post"])
    def verification(self, request, pk=None):
        data = _valid(s.VerificationSerializer, request)
        org = services.set_verified(request.user, pk, data["verified"], data["reason"])
        return Response({"id": str(org.pk), "is_verified": org.is_verified})


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class WatchlistViewSet(StewardshipViewSet):
    """Published people who may be living, and when consent was last checked."""

    permission_classes = [IsSteward]
    lookup_value_regex = r"\d+"

    def list(self, request):
        rows = services.possibly_living()
        term = (request.query_params.get("q") or "").strip()
        if term:
            rows = rows.filter(name__icontains=term)
        latest: dict = {}
        for check in ConsentCheck.objects.all():  # newest first
            latest.setdefault(check.person_id, check)
        limit = date.today() - services.STALE_AFTER
        fresh = [pk for pk, c in latest.items() if c.checked_on >= limit]
        counts = {
            "never": rows.exclude(pk__in=latest).count(),
            "stale": rows.filter(pk__in=latest).exclude(pk__in=fresh).count(),
            "current": rows.filter(pk__in=fresh).count(),
        }
        state = request.query_params.get("state")
        if state == "never":
            rows = rows.exclude(pk__in=latest)
        elif state == "stale":
            rows = rows.filter(pk__in=latest).exclude(pk__in=fresh)
        elif state == "current":
            rows = rows.filter(pk__in=fresh)

        def build(window):
            names = services.people(
                [latest[p.pk].checked_by_id for p in window if p.pk in latest]
            )
            out = []
            for person in window:
                check = latest.get(person.pk)
                out.append(
                    {
                        "id": person.pk,
                        "name": records.label_of(person),
                        "birth_date": person.birth_date,
                        "last_check": None
                        if check is None
                        else {
                            "checked_on": check.checked_on,
                            "note": check.note,
                            "checked_by": names.get(str(check.checked_by_id)),
                            "stale": check.checked_on < limit,
                        },
                    }
                )
            return out

        response = self.page(rows, build)
        response.data["state_counts"] = counts
        return response

    @action(detail=True, methods=["get", "post"])
    def checks(self, request, pk=None):
        if request.method == "POST":
            data = _valid(s.ConsentCheckSerializer, request)
            row = services.record_consent_check(
                request.user, pk, note=data["note"], checked_on=data["checked_on"]
            )
            return Response(
                {"id": str(row.pk), "checked_on": row.checked_on}, status=201
            )
        rows = list(ConsentCheck.objects.filter(person_id=pk)[:50])
        names = services.people([c.checked_by_id for c in rows])
        return Response(
            [
                {
                    "id": str(c.pk),
                    "checked_on": c.checked_on,
                    "note": c.note,
                    "checked_by": names.get(str(c.checked_by_id)),
                }
                for c in rows
            ]
        )


def _authority_payload(rows):
    found = records.summaries(
        (link.record_type, link.record_id) for a in rows for link in a.records.all()
    )
    return [
        {
            "id": str(a.pk),
            "name": a.name,
            "kind": a.kind,
            "scope_note": a.scope_note,
            "stance": a.stance,
            "stance_note": a.stance_note,
            "stance_on": a.stance_on,
            "records": [
                found[(x.record_type, x.record_id)]
                for x in a.records.all()
                if (x.record_type, x.record_id) in found
            ],
            "updated_at": a.updated_at,
        }
        for a in rows
    ]


@extend_schema(responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
class CommunityAuthorityViewSet(StewardshipViewSet):
    permission_classes = [IsSteward]

    def list(self, request):
        rows = CommunityAuthority.objects.prefetch_related("records").order_by(
            "name", "pk"
        )
        stance = request.query_params.get("stance")
        if stance:
            rows = rows.filter(stance=stance)
        term = (request.query_params.get("q") or "").strip()
        if term:
            rows = rows.filter(Q(name__icontains=term) | Q(scope_note__icontains=term))
        response = self.page(rows, _authority_payload)
        response.data["stance_counts"] = dict(
            CommunityAuthority.objects.values_list("stance")
            .annotate(n=Count("pk"))
            .order_by()
        )
        return response

    def _save(self, request, authority):
        data = dict(
            _valid(
                s.AuthoritySerializer,
                request,
                partial=authority is not None,
                instance=authority,
            )
        )
        links = data.pop("records", None)
        if links is not None:
            links = [(link["record_type"], link["record_id"]) for link in links]
        reason = data.pop("reason", "")
        saved = services.save_authority(request.user, authority, data, links, reason)
        return _authority_payload([saved])[0]

    def create(self, request):
        return Response(self._save(request, None), status=201)

    def partial_update(self, request, pk=None):
        return Response(
            self._save(request, get_object_or_404(CommunityAuthority, pk=pk))
        )

    def destroy(self, request, pk=None):
        authority = get_object_or_404(CommunityAuthority, pk=pk)
        services.remove_authority(
            request.user, authority, str(request.query_params.get("reason") or "")
        )
        return Response(status=204)
