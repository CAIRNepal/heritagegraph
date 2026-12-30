/**
 * Contributor-facing plain language for ontology form fields.
 *
 * Registry keys stay API-stable; labels/help shown in OntologyForm are remapped
 * here so community contributors never see CRM verb phrases or CRMinf jargon.
 */

import type { OntologyField } from '@/lib/ontology/types';

interface PlainFieldCopy {
  label?: string;
  description?: string;
  help?: string;
  /** Hide from the default contribute form (still in schema for experts / API). */
  hideByDefault?: boolean;
}

/** Registry class key → everyday name shown on hub + form chrome. */
export const CONTRIBUTE_CLASS_PLAIN_LABELS: Readonly<Record<string, string>> = {
  entity: 'Something else',
  structure: 'Building or temple',
  iconography: 'Painting or statue',
  monument: 'Monument',
  object: 'Museum object or inscription',
  manuscript: 'Manuscript',
  document: 'Reference or archival record',
  deity: 'Deity',
  tradition: 'Tradition',
  location: 'Place',
  period: 'Historical period',
  calendar: 'Calendar system',
  syncretism: 'Shared deity names',
  person: 'Person',
  guthi: 'Guthi',
  caste_group: 'Community group',
  entity_proposal: 'Same thing, two records',
  ritual: 'Ritual',
  festival: 'Festival',
  event: 'Historical event',
  production: 'Making or building',
  consecration: 'Consecration',
  enshrinement: 'Enshrinement',
  transfer_of_custody: 'Change of stewardship',
  kumari_tenure: 'Living Goddess tenure',
  kumari_selection: 'Living Goddess selection',
  kumari_retirement: 'Living Goddess retirement',
  source: 'Book or document',
  data_source: 'Evidence record',
  assertion: 'A claim with evidence',
};

export function plainContributeClassLabel(
  registryKey: string,
  fallback?: string,
): string {
  return CONTRIBUTE_CLASS_PLAIN_LABELS[registryKey] || fallback || registryKey;
}

/** Key → plain copy. Applied in OntologyForm FieldRenderer. */
export const CONTRIBUTE_FIELD_PLAIN_COPY: Readonly<Record<string, PlainFieldCopy>> = {
  was_documented_by: {
    label: 'Source or document',
    description: 'Book, inscription, oral history, or other evidence for this record.',
    help: 'Pick an existing source, or leave blank if you will add one later.',
  },
  documented_in_source: {
    label: 'Mentioned in',
    description: 'Where this was written about or recorded.',
  },
  has_assertion: {
    label: 'Linked claims',
    description: 'Optional expert claims attached to this record.',
    hideByDefault: true,
  },
  asserts_about_entity: {
    label: 'About (place, person, or thing)',
    description: 'What heritage item is this claim about?',
    help: 'Search for an existing record, or create one first.',
  },
  asserts_about_event: {
    label: 'About (event or ritual)',
    description: 'If the claim is about an event, pick it here.',
  },
  was_derived_from_source: {
    label: 'Main source',
    description: 'The evidence that supports this claim.',
    help: 'Every claim should point to at least one source when you can.',
  },
  was_attributed_to_agent: {
    label: 'Who said this?',
    description: 'Author, priest, scholar, or community member behind the claim.',
  },
  asserted_property: {
    label: 'What are you claiming?',
    description: 'Short name for the fact (for example: founding year, patron deity).',
    help: 'Use everyday words. Example: “Founded in” or “Honours the deity”.',
  },
  asserted_value: {
    label: 'Details of the claim',
    description: 'The value or statement you believe is true.',
    help: 'Example: “1647 CE” or “Matsyendranath”.',
  },
  assertion_content: {
    label: 'Full statement (optional)',
    description: 'Write the claim in a full sentence if helpful.',
  },
  confidence_score: {
    label: 'How sure are you?',
    description: 'Your confidence in this claim (0 = unsure, 1 = very sure).',
    help: 'If you are not sure, use a lower number. Reviewers will see this.',
  },
  justification_note: {
    label: 'Why do you believe this?',
    description: 'A short note for reviewers — how you know, or who told you.',
  },
  crminf_conclusion: {
    label: 'Expert conclusion note',
    description: 'Optional technical conclusion for specialists.',
    hideByDefault: true,
  },
  used_materials: {
    label: 'Materials used',
    description: 'What it was made from (wood, brick, metal, etc.).',
  },
  route_places: {
    label: 'Places on the route',
    description: 'Stops or neighbourhoods along a procession or journey.',
  },
  // `note` is published as the record's public description.
  note: { label: 'Description' },
  structure_type: {
    label: 'What kind of structure is it?',
    description: 'Pick the closest type. Choose Other if none fits.',
  },
  place_coordinates: { label: 'Where is it on the map?' },
  existence_status: { label: 'Does it still exist?' },
  last_known_existence_date: { label: 'Last known to exist' },
  hypothesized_location: { label: 'Possible original location' },
  managed_by_guthi: { label: 'Looked after by (Guthi)' },
  participates_in_ritual: { label: 'Used in rituals' },
  // Relation slots: the registry label is the ontology property name
  // ("Is Enshrined Through Event"). The generated descriptions are already
  // plain, so only the label is replaced.
  birth_timespan: { label: 'Born' },
  death_timespan: { label: 'Died' },
  publication_timespan: { label: 'Published' },
  member_of_group: { label: 'Member of' },
  carried_out_activity: { label: 'Activities' },
  carried_out_by: { label: 'Carried out by' },
  had_participant: { label: 'Participants' },
  performed_by_group: { label: 'Performed by (group)' },
  commissioned_by: { label: 'Commissioned by' },
  took_place_at: { label: 'Where it took place' },
  includes_ritual_event: { label: 'Rituals in this festival' },
  is_part_of_festival: { label: 'Part of festival' },
  is_critical_for_festival: { label: 'Essential to the festival' },
  ritual_on_structure: { label: 'Temple or monument' },
  has_religious_tradition: { label: 'Religious tradition' },
  is_depicted_in: { label: 'Depicted in' },
  is_invoked_in_ritual: { label: 'Invoked in rituals' },
  is_enshrined_through_event: { label: 'Enshrinement events' },
  depicts_deity: { label: 'Deity depicted' },
  enshrined_deity: { label: 'Deity enshrined' },
  enshrined_in_structure: { label: 'Enshrined in temple' },
  consecrated_object: { label: 'Murti consecrated' },
  has_architectural_style: { label: 'Architectural style' },
  has_component: { label: 'Parts of the building' },
  has_condition_assessment: { label: 'Condition assessments' },
  has_current_location: { label: 'Where it is now' },
  has_custody_event: { label: 'Changes of stewardship' },
  was_produced_by_event: { label: 'How it was made' },
  destruction_event: { label: 'Destroyed in' },
  produced_object: { label: 'What was made' },
  used_technique: { label: 'Technique used' },
  used_by: { label: 'Used by' },
  has_membership: { label: 'Members' },
  holds_custody_of: { label: 'Cares for' },
  transferred_object: { label: 'What changed hands' },
  transferred_from_actor: { label: 'From' },
  transferred_to_actor: { label: 'To (person or group)' },
  transferred_to_guthi: { label: 'To (Guthi)' },
  selected_person: { label: 'Girl selected' },
  ended_tenure_of: { label: 'Tenure ended' },
  has_retirement_event: { label: 'Retirement' },
  has_provenance_assertion: { label: 'Sourced statements' },
  is_primary_for_tradition: { label: 'Main tradition using it' },
  is_about: { label: 'About' },
  datacite_creator: { label: 'Author or creator' },
  datacite_publisher: { label: 'Publisher' },
  datacite_identifier: { label: 'Identifier (DOI, ISBN, catalogue number)' },
  datacite_identifier_type: { label: 'Kind of identifier' },
  datacite_resource_type: { label: 'Kind of resource' },
  supersedes_assertion: { label: 'Replaces claim' },
};

/**
 * The registry calls every record's label slot just "Name", which reads as the
 * contributor's own name. Name the thing being described instead.
 */
const NAME_SUBJECT_OVERRIDES: Readonly<Record<string, string>> = {
  entity: 'the heritage item',
  syncretism: 'this shared deity',
};

function nameFieldCopy(classKey: string | undefined): PlainFieldCopy {
  const plainClass = classKey ? CONTRIBUTE_CLASS_PLAIN_LABELS[classKey] : undefined;
  const thing =
    (classKey && NAME_SUBJECT_OVERRIDES[classKey]) ??
    (plainClass ? `this ${plainClass.toLowerCase()}` : 'the heritage item');
  return {
    label: `Name of ${thing}`,
    description: `The name people know it by. Not your own name: you are already signed in.`,
  };
}

/**
 * Fields asked before all others on the contribute form, whatever their
 * registry order: say what the record is about before linking it to anything.
 */
const CONTRIBUTE_FIELDS_FIRST: readonly string[] = ['name'];

/** Sort key for the contribute form: fields named above first, then registry order. */
export function contributeFieldRank(field: OntologyField): number {
  const i = CONTRIBUTE_FIELDS_FIRST.indexOf(field.key);
  return i >= 0 ? i - CONTRIBUTE_FIELDS_FIRST.length : 0;
}

/**
 * The structure API stores `structure_type` as one value from a fixed list and
 * rejects anything else, while the ontology models it as an open relation. Ask
 * it as a single choice from that list so a contribution cannot fail on it.
 * Keep in step with STRUCTURE_TYPE_CHOICES in apps/cidoc_data/models.py.
 */
const STRUCTURE_TYPE_OPTIONS: NonNullable<OntologyField['options']> = [
  { value: 'Temple', label: 'Temple' },
  { value: 'Stupa', label: 'Stupa' },
  { value: 'Chaitya', label: 'Chaitya' },
  { value: 'Pati', label: 'Pati (open pavilion)' },
  { value: 'Sattal', label: 'Sattal (multi-storey rest house)' },
  { value: 'Dharmashala', label: 'Dharmashala (pilgrim lodge)' },
  { value: 'DhungeDhara', label: 'Dhunge dhara (stone spout)' },
  { value: 'Pokhari', label: 'Pokhari (pond or tank)' },
  { value: 'Other', label: 'Other' },
];

/** Contribute-form shape changes for a field of one class, applied after the copy. */
function contributeFieldShape(field: OntologyField, classKey: string | undefined): OntologyField {
  if (classKey === 'structure' && field.key === 'structure_type') {
    return { ...field, type: 'select', multivalued: false, options: STRUCTURE_TYPE_OPTIONS };
  }
  return field;
}

/** Apply plain-language overrides for contribute UI. */
export function withContributePlainCopy(
  field: OntologyField,
  opts?: { showExpertFields?: boolean; classKey?: string },
): OntologyField | null {
  const plain =
    field.key === 'name'
      ? nameFieldCopy(opts?.classKey)
      : CONTRIBUTE_FIELD_PLAIN_COPY[field.key];
  if (!plain) return contributeFieldShape(field, opts?.classKey);
  if (plain.hideByDefault && !opts?.showExpertFields) return null;
  return contributeFieldShape(
    {
      ...field,
      label: plain.label ?? field.label,
      description: plain.description ?? field.description,
      help: plain.help ?? field.help,
    },
    opts?.classKey,
  );
}
