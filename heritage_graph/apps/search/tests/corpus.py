"""A small published catalog, plus records that must never be found."""

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Festival,
    Guthi,
    Monument,
    Person,
)

LEAK = "Zleak"
PATAN = "Pāṭan Durbar Square"  # Pāṭan Durbar Square


def build_corpus():
    S = ArchitecturalStructure.objects.create
    S(
        name="Pashupatinath Temple",
        status="accepted",
        structure_type="temple",
        location_name="Kathmandu",
        construction_date="c. 400",
        description="A Hindu temple complex on the Bagmati river.",
    )
    S(
        name="Swayambhunath Stupa",
        status="accepted",
        structure_type="stupa",
        location_name="Kathmandu",
        construction_date="5th century",
        description="A hilltop stupa, also called Swoyambhu, overlooking the valley.",
    )
    S(
        name=PATAN,
        status="accepted",
        structure_type="palace",
        location_name="Patan",
        construction_date="1637",
        description="Royal palace complex of the Malla kings.",
    )
    S(
        name="Bhaktapur Durbar Square",
        status="accepted",
        structure_type="palace",
        location_name="Bhaktapur",
        construction_date="1702",
        description="Medieval royal square.",
    )
    Monument.objects.create(
        name="Boudhanath Stupa",
        status="accepted",
        monument_type="stupa",
        location_name="Kathmandu",
        construction_date="1500/1600",
    )
    Deity.objects.create(
        name="Pashupati",
        status="accepted",
        alternate_names="Pashupatinath, Lord of Animals",
    )
    Person.objects.create(
        name="Prithvi Narayan Shah",
        status="accepted",
        aliases="Prithvinarayan Shah, Prithivi Narayan Shah",
        birth_date="1723",
        death_date="1775",
    )
    Festival.objects.create(
        name="Indra Jatra",
        status="accepted",
        labels={"ne": "इन्द्रजात्रा"},
        description="A chariot festival in Kathmandu.",
        location_name="Kathmandu",
        date="1500",
    )
    Guthi.objects.create(name="Newar Guthi", status="accepted")

    # Never visible, in every surface:
    S(name=f"{LEAK} Draft Temple", status="draft", description="Pashupatinath draft")
    S(name=f"{LEAK} Rejected Temple", status="rejected")
    Deity.objects.create(
        name=f"{LEAK} Restricted Shrine", status="accepted", access_tier="restricted"
    )
