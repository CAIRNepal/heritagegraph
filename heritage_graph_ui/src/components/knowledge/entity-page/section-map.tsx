import type { ComponentType } from "react";
import { FactsSection } from "./facts-section";
import { HeaderSection } from "./header-section";
import { SignalsSection } from "./signals-section";
import type { EntityPageSection } from "./types";

/**
 * Section components keyed by the section `type` the backend registry emits.
 * Adding a section is one entry here plus one `register_section` call on the
 * backend; the overview itself has no per-section branches. A type with no
 * component is skipped, so the backend can ship a section before the UI does.
 */
export const SECTION_COMPONENTS: Record<string, ComponentType<{ data: any }>> = {
  header: HeaderSection,
  signals: SignalsSection,
  facts: FactsSection,
};

export function renderSection(section: EntityPageSection) {
  const Component = SECTION_COMPONENTS[section.type];
  if (!Component) return null;
  return <Component key={section.key} data={section.data} />;
}
