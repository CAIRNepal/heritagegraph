// AUTO-GENERATED — do not edit by hand.
// Source:  ontology/HeritageGraph.yaml (enums section)
// Regen:   python3 tools/gen_heritage_viz_config.py
// Hash:    4e07165835016a3c
//
// Controlled vocabularies for select fields in contribution forms.
// Edit permissible_values in the schema, then re-run the generator.


export const ontologyEnums = {
  ConditionType: [
    { value: "Good", label: "Good", description: "No significant damage" },
    { value: "Damaged", label: "Damaged", description: "Partially damaged" },
    { value: "Ruined", label: "Ruined", description: "Severely damaged or collapsed" },
    { value: "Restored", label: "Restored", description: "Repaired and stabilized" },
  ],

  AccessProtocol: [
    { value: "Open", label: "Open", description: "No community restriction on access or publication" },
    { value: "CommunityUseOnly", label: "CommunityUseOnly", description: "For use within the community concerned; not for general publication" },
    { value: "InitiatesOnly", label: "InitiatesOnly", description: "Restricted to initiates (e.g. the agam deity and rites of a lineage or monastery)" },
    { value: "SecretSacred", label: "SecretSacred", description: "Secret or sacred knowledge with specific conditions of access" },
    { value: "Seasonal", label: "Seasonal", description: "Access or use only at certain times (e.g. during a festival)" },
  ],

  ExistenceStatus: [
    { value: "Extant", label: "Extant", description: "Currently exists in physical form" },
    { value: "PartiallyExtant", label: "PartiallyExtant", description: "Fragments or ruins remain" },
    { value: "Destroyed", label: "Destroyed", description: "Known to have been destroyed; no physical remains" },
    { value: "Lost", label: "Lost", description: "Existence documented but location/remains unknown" },
    { value: "Hypothetical", label: "Hypothetical", description: "Theorized (e.g. a reconstruction on paper only); never physically realized" },
    { value: "Reconstructed", label: "Reconstructed", description: "Destroyed or collapsed and rebuilt: it exists again in physical form, with a documented reconstruction (record the reconstruction as an event, e.g. crm:E11_Modification)" },
    { value: "Unknown", label: "Unknown", description: "Existence status uncertain" },
  ],

  RitualType: [
    { value: "NityaPuja", label: "NityaPuja", description: "Daily mandatory worship" },
    { value: "NaimittikaPuja", label: "NaimittikaPuja", description: "Occasional/Festival worship" },
    { value: "KamyaPuja", label: "KamyaPuja", description: "Desire-based optional worship" },
    { value: "Abhisheka", label: "Abhisheka", description: "Ritual bathing/anointing of deity" },
    { value: "Homa", label: "Homa", description: "Fire offering ritual" },
    { value: "Bhajan", label: "Bhajan", description: "Devotional singing ritual" },
    { value: "Yagna", label: "Yagna", description: "Vedic sacrifice ritual" },
    { value: "Vrata", label: "Vrata", description: "Vow observance ritual" },
    { value: "Jatra", label: "Jatra", description: "Festival procession ritual" },
    { value: "ChariotProcession", label: "ChariotProcession", description: "Ritual chariot pulling" },
    { value: "MaskedPerformance", label: "MaskedPerformance", description: "Ritual masked dance" },
    { value: "RitualConsecration", label: "RitualConsecration", description: "Consecration/activation ritual" },
    { value: "ProcessionRitual", label: "ProcessionRitual", description: "Ritual procession/movement" },
    { value: "InstallationRitual", label: "InstallationRitual", description: "Installation/enshrinement ritual" },
    { value: "DeinstallationRitual", label: "DeinstallationRitual", description: "De-installation/conclusion ritual" },
    { value: "ReturningRitual", label: "ReturningRitual", description: "Return to normal state ritual" },
    { value: "Circumambulation", label: "Circumambulation", description: "Ritual circular movement around sacred site" },
    { value: "RelicTour", label: "RelicTour", description: "Procession with sacred relics between sites" },
    { value: "ProcessionalMovement", label: "ProcessionalMovement", description: "General ritual movement between locations" },
  ],

  DatePrecision: [
    { value: "Exact", label: "Exact", description: "Precise date known" },
    { value: "Year", label: "Year", description: "Year-level precision only" },
    { value: "Month", label: "Month", description: "Month-level precision (e.g. a lunar month of a given year)" },
    { value: "Decade", label: "Decade", description: "Within 10-year range" },
    { value: "Century", label: "Century", description: "Within century range" },
    { value: "Circa", label: "Circa", description: "Approximate date" },
  ],

  SyncreticType: [
    { value: "Equivalence", label: "Equivalence", description: "Claimed identity: the two are held to be one deity in different traditions (e.g. Avalokiteshvara meaning: heritageGraph:Equivalence and Matsyendranath for Newar Buddhists)" },
    { value: "Appropriation", label: "Appropriation", description: "Claimed adoption: one tradition is held to have taken the deity over from the other" },
    { value: "Fusion", label: "Fusion", description: "Claimed combination: the deity is held to combine features of deities of several traditions" },
    { value: "Historical", label: "Historical", description: "Claimed historical derivation: the deity is held to have developed from the other over time" },
  ],

  ArchitecturalStyle: [
    { value: "Pagoda", label: "Pagoda style", description: "Multi-tiered roof form of the Kathmandu Valley, as in the Newar tiered temple: roofs that diminish upward and rest on carved struts (also used on other building types)" },
    { value: "Shikhara", label: "Shikhara style", description: "North Indian spire-shaped style" },
    { value: "Dome", label: "Dome style", description: "Dome-based style (Mughal/Neo-classical influence)" },
    { value: "Chaitya", label: "Chaitya style", description: "Buddhist votive shrine style" },
    { value: "Stupa", label: "Stupa style", description: "Buddhist dome-shaped reliquary" },
  ],

  GuthiType: [
    { value: "SiGuthi", label: "SiGuthi", description: "Death guthi (si guthi): the association whose members carry out the cremation and death rites meaning: heritageGraph:SiGuthi of member households" },
    { value: "JatraGuthi", label: "JatraGuthi", description: "Festival organization trust" },
    { value: "PujaGuthi", label: "PujaGuthi", description: "Daily worship trust" },
    { value: "TempleGuthi", label: "Deity guthi", description: "Deity guthi (dyah guthi): an association, usually endowed with land, that keeps up the worship and meaning: heritageGraph:TempleGuthi the festival of a deity at its temple or shrine" },
    { value: "NashaGuthi", label: "NashaGuthi", description: "Music and dance trust" },
    { value: "SanaGuthi", label: "SanaGuthi", description: "Funeral association (sanah guthi): the association that organises the funeral procession and meaning: heritageGraph:SanaGuthi cremation of member households; in some localities it and the si guthi are one body" },
    { value: "SanGuthi", label: "SanGuthi", description: "Variant spelling of sanah guthi" },
    { value: "RajGuthi", label: "RajGuthi", description: "Raj guthi (state trust): a guthi in which the Guthi Sansthan holds rights and which it manages meaning: heritageGraph:RajGuthi and operates, under the Guthi Corporation Act 2033 BS (1976); a legal-administrative status, not a functional type" },
  ],

  EndowmentEventType: [
    { value: "Founding", label: "Founding of an endowment", description: "Dedication of land or other property that creates an endowment (and usually its Guthi)." },
    { value: "Augmentation", label: "Augmentation of an endowment", description: "Addition of land or other property to an existing endowment." },
    { value: "Nationalisation", label: "Nationalisation of an endowment", description: "Transfer of an endowment to state administration (e.g. the Guthi Sansthan, established 1964 CE / VS 2021)." },
    { value: "Alienation", label: "Alienation of an endowment", description: "Loss of endowed property to private or other ownership (sale, encroachment, registration in a private name)." },
  ],

  CulturalEntityCategory: [
    { value: "monument", label: "Monument", description: "Monument or built heritage" },
    { value: "artifact", label: "Artifact" },
    { value: "ritual", label: "Ritual" },
    { value: "festival", label: "Festival" },
    { value: "tradition", label: "Tradition" },
    { value: "document", label: "Document" },
    { value: "other", label: "Other" },
  ],

} as const;

export type EnumKey = keyof typeof ontologyEnums;
