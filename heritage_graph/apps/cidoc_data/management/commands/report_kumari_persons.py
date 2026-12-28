"""Person records a curator should look at because of Kumari data. Read-only.

A Person stays public unless a curator decides otherwise. This lists the ones
tied to a Kumari record or carrying a Living Goddess claim. Nothing is changed,
and names are printed only with ``--show-names``.
"""

from __future__ import annotations

from collections import Counter, defaultdict

from apps.cidoc_data.models import (
    EntityRef,
    HeritageAssertion,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
    Person,
)
from apps.cidoc_data.publication_policy import withheld_property_q
from django.contrib.contenttypes.models import ContentType
from django.core.management.base import BaseCommand

#: Columns of the Kumari records that hold a person: an id, or a typed name.
PERSON_COLUMNS = (
    (KumariTenure, "had_participant"),
    (KumariSelection, "selected_person"),
    (KumariRetirement, "carried_out_by"),
)


def find_persons() -> dict[int, Counter]:
    """Person id to the number of ties of each kind.

    ``column``: a Kumari record stores this id. ``name_match``: it stores the
    same text as a name or alias, so it may be someone else. ``link``: a stored
    reference. ``claim``: an assertion on a withheld predicate, or with a
    Kumari record at the other end.
    """
    by_name = defaultdict(set)
    ids = set()
    for person in Person.objects.only("id", "name", "aliases").iterator():
        ids.add(person.pk)
        for label in (person.name, *(person.aliases or "").split(",")):
            if label.strip():
                by_name[label.strip().casefold()].add(person.pk)

    found: dict[int, Counter] = defaultdict(Counter)
    for model, column in PERSON_COLUMNS:
        for value in model.objects.values_list(column, flat=True):
            for part in (value or "").replace(";", ",").split(","):
                part = part.strip()
                if part.isdigit():
                    if int(part) in ids:
                        found[int(part)]["column"] += 1
                else:
                    for pk in by_name.get(part.casefold(), ()):
                        found[pk]["name_match"] += 1

    person_ct = ContentType.objects.get_for_model(Person)
    private = [ContentType.objects.get_for_model(model) for model, _ in PERSON_COLUMNS]
    for pk in EntityRef.objects.filter(
        from_content_type__in=private, to_content_type=person_ct
    ).values_list("to_object_id", flat=True):
        found[pk]["link"] += 1

    claims = HeritageAssertion.objects.all()
    for near, near_id, far in (
        ("content_type", "object_id", "object_content_type"),
        ("object_content_type", "object_object_id", "content_type"),
    ):
        on_person = claims.filter(**{near: person_ct})
        rows = on_person.filter(withheld_property_q()) | on_person.filter(
            **{f"{far}__in": private}
        )
        for pk in rows.values_list(near_id, flat=True):
            if pk in ids:
                found[pk]["claim"] += 1
    return found


class Command(BaseCommand):
    help = "List Person records tied to Kumari data, for a curator to review."

    def add_arguments(self, parser):
        parser.add_argument(
            "--show-names",
            action="store_true",
            help="Also print names. Do not send this output to shared logs.",
        )

    def handle(self, *args, **options):
        found = find_persons()
        names = {}
        if options["show_names"]:
            names = dict(Person.objects.filter(pk__in=found).values_list("pk", "name"))
        for pk in sorted(found):
            ties = ", ".join(f"{k}={v}" for k, v in sorted(found[pk].items()))
            label = f" [{names[pk]}]" if pk in names else ""
            self.stdout.write(f"person {pk}: {ties}{label}")
        self.stdout.write(f"{len(found)} person records to review. Nothing changed.")
