"""Suggest, list and decide translations of published records (ADR 0003)."""

from __future__ import annotations

import languages
from apps.cidoc_data import public_catalog, translations
from apps.cidoc_data.permissions import IsPrivilegedCurator, is_privileged_curator
from django.contrib.contenttypes.models import ContentType
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from . import machine, transitions
from .models import TranslationSuggestion
from .serializers import (
    DecisionInputSerializer,
    HumanSuggestionInputSerializer,
    SuggestionInputSerializer,
    SuggestionSerializer,
)


def _error(code: str, message: str, http: int = status.HTTP_400_BAD_REQUEST) -> Response:
    return Response({"code": code, "detail": message}, status=http)


class _Rejected(Exception):
    def __init__(self, response: Response):
        self.response = response


def _target(data: dict):
    """``(record, slot, language, source_text)`` for a valid request, else raise ``_Rejected``."""
    found = public_catalog.resolve(data["ref"])
    if found is None:
        raise _Rejected(_error("not_found", "No published record has that reference.", 404))
    _kind, record = found
    model = type(record)
    slot = data["slot"]
    if slot not in translations.translatable_fields(model):
        raise _Rejected(_error("bad_slot", "This field cannot be translated."))
    try:
        language = translations.validate_language_tag(data["language"], allow_blank=False)
    except ValueError as exc:
        raise _Rejected(_error("bad_language", str(exc))) from exc
    own = languages.canonical(record.content_language) if record.content_language else languages.default_content()
    if language == own:
        raise _Rejected(_error("same_language", "That is the language the record is written in."))
    source_text = str(getattr(record, slot, "") or "").strip()
    if not source_text:
        raise _Rejected(_error("empty_source", "The record has no text in this field yet."))
    return record, slot, language, source_text, own


class TranslationSuggestionViewSet(viewsets.GenericViewSet):
    serializer_class = SuggestionSerializer
    permission_classes = [permissions.IsAuthenticated]
    queryset = TranslationSuggestion.objects.select_related(
        "content_type", "created_by", "reviewed_by"
    )

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if is_privileged_curator(user) and self.request.query_params.get("mine") != "1":
            return qs
        return qs.filter(created_by=user)

    def get_permissions(self):
        if self.action in ("accept", "reject"):
            return [permissions.IsAuthenticated(), IsPrivilegedCurator()]
        return super().get_permissions()

    def get_throttles(self):
        if self.action == "machine":
            self.throttle_scope = "translation_machine"
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def list(self, request):
        """Reviewers see every suggestion; everyone else sees their own. ``?status=`` filters."""
        qs = self.get_queryset()
        wanted = request.query_params.get("status", TranslationSuggestion.Status.PENDING)
        if wanted != "all":
            if wanted not in TranslationSuggestion.Status.values:
                return _error("bad_status", "Unknown status.")
            qs = qs.filter(status=wanted)
        return Response(SuggestionSerializer(qs[:200], many=True).data)

    def create(self, request):
        """A person proposes a translation. It waits for a reviewer."""
        body = HumanSuggestionInputSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            record, slot, language, source_text, own = _target(body.validated_data)
        except _Rejected as r:
            return r.response
        row = self._store(
            request, record, slot, language, body.validated_data["text"],
            source_text, own, TranslationSuggestion.Origin.HUMAN, "",
        )
        return Response(SuggestionSerializer(row).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"], url_path="machine")
    def machine(self, request):
        """Ask the machine for a draft. It is stored as a suggestion and waits for a reviewer."""
        body = SuggestionInputSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        if not machine.is_configured():
            return _error(
                "machine_unavailable",
                "Machine translation is not configured on this server.",
                status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            record, slot, language, source_text, own = _target(body.validated_data)
        except _Rejected as r:
            return r.response
        try:
            text, engine = machine.translate(source_text, own, language)
        except ValueError as exc:
            return _error("too_long", str(exc))
        except machine.MachineTranslationUnavailable as exc:
            return _error("machine_unavailable", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)
        row = self._store(
            request, record, slot, language, text, source_text, own,
            TranslationSuggestion.Origin.MACHINE, engine,
        )
        return Response(SuggestionSerializer(row).data, status=status.HTTP_201_CREATED)

    def _store(self, request, record, slot, language, text, source_text, own, origin, engine):
        return TranslationSuggestion.objects.create(
            content_type=ContentType.objects.get_for_model(type(record), for_concrete_model=True),
            object_id=str(record.pk),
            slot=slot,
            language=language,
            text=text,
            source_language=own,
            source_text=source_text,
            origin=origin,
            engine=engine,
            created_by=request.user,
        )

    def _decide(self, request, pk, fn):
        row = self.get_queryset().filter(pk=pk).first()
        if row is None:
            return _error("not_found", "No such suggestion.", 404)
        note = DecisionInputSerializer(data=request.data)
        note.is_valid(raise_exception=True)
        try:
            done = fn(row, request.user, note.validated_data["note"])
        except transitions.ReviewError as exc:
            return _error(exc.code, exc.message, exc.status)
        return Response(SuggestionSerializer(done).data)

    @action(detail=True, methods=["post"])
    def accept(self, request, pk=None):
        return self._decide(request, pk, transitions.accept)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decide(request, pk, transitions.reject)
