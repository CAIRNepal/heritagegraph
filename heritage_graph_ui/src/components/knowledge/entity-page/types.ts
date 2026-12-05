/** Payload of `GET /api/v1/cidoc/<resource>/<id>/page/` (see apps/cidoc_data/entity_page.py). */

export interface EntityPageChip {
  field: string;
  value: string | string[] | number | boolean | null;
  label: string;
}

export interface HeaderSectionData {
  name: string;
  alternate_names: { lang: string; value: string }[];
  domain: string | null;
  chips: EntityPageChip[];
}

export interface SignalsSectionData {
  items: { key: string; value: unknown; label: string }[];
}

export interface FactsSectionData {
  items: { field: string; label: string; value: unknown; display: string }[];
}

export interface EntityPageSection<T = unknown> {
  key: string;
  type: string;
  data: T;
}

export interface EntityPagePayload {
  id: number | string;
  domain: string | null;
  sections: EntityPageSection[];
}
