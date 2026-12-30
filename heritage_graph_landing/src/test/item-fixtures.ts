import { apiRecord } from "@/test/fixtures";
import type { ApiRecord } from "@/lib/catalog-api";

/** Made-up catalogue entries of the three item kinds, shaped like the public catalog payloads. */

const COMMON = {
  wikidata_id: null,
  image: null,
  name_ne: "",
  labels: {},
  paragraphs: [],
  location: "",
  type: "",
  summary: "",
  external_ids: {},
  version: null,
} satisfies Partial<ApiRecord>;

export function apiManuscript(over: Partial<ApiRecord> = {}): ApiRecord {
  return apiRecord({
    ...COMMON,
    id: "hg-manuscript-7",
    ref: "hg-manuscript-7",
    category: "manuscripts",
    kind: "manuscript",
    class_label: "Manuscript",
    name: "Test Stotrasaṅgraha",
    country: "NP",
    facts: [
      { label: "Date", value: "NS 836" },
      { label: "Years", value: "1716" },
      { label: "Script", value: "Devanagari" },
      { label: "Language", value: "Sanskrit" },
      { label: "Material", value: "paper" },
      { label: "Folios", value: "12" },
      { label: "Subject", value: "Stotra" },
      { label: "State", value: "incomplete" },
      { label: "Kept by", value: "Test Archive" },
      { label: "Reel number", value: "T 12/34" },
      { label: "Record page", value: "https://catalogue.example.org/T-12-34" },
    ],
    licence: { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
    ...over,
  });
}

export function apiObject(over: Partial<ApiRecord> = {}): ApiRecord {
  return apiRecord({
    ...COMMON,
    id: "hg-object-3",
    ref: "hg-object-3",
    category: "objects",
    kind: "object",
    class_label: "Object",
    name: "Test ritual lamp",
    type: "Lamp",
    facts: [
      { label: "Type", value: "Lamp" },
      { label: "Material", value: "Copper alloy" },
      { label: "Dimensions", value: "H. 20 cm" },
      { label: "Kept by", value: "Test Museum" },
      { label: "Accession number", value: "1999.1" },
    ],
    ...over,
  });
}

export function apiDocument(over: Partial<ApiRecord> = {}): ApiRecord {
  return apiRecord({
    ...COMMON,
    id: "hg-document-5",
    ref: "hg-document-5",
    category: "documents",
    kind: "document",
    class_label: "Document",
    name: "A test survey of water spouts",
    facts: [
      { label: "Authors", value: "A. Tester; B. Example" },
      { label: "Date", value: "2004" },
      { label: "Publisher", value: "Test Press" },
      { label: "Identifier scheme", value: "DOI" },
      { label: "Identifier", value: "10.0000/test" },
      { label: "Licence or limits of the document", value: "All rights reserved; cited only." },
    ],
    ...over,
  });
}
