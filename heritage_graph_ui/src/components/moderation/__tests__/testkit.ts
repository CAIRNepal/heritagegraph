import { createTranslator } from "use-intl";
import en from "../../../../messages/en.json";

/** next-intl stand-in that resolves real English messages with {var} interpolation. */
export function makeTranslator(ns: string) {
  return (key: string, vals?: Record<string, string | number>) => {
    const value = `${ns}.${key}`
      .split(".")
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
    if (typeof value !== "string") throw new Error(`missing message ${ns}.${key}`);
    return value.replace(/\{(\w+)\}/g, (_, k) => String(vals?.[k] ?? ""));
  };
}

const translators = new Map<string, unknown>();
/** `vi.mock("next-intl", ...)` body with the real formatter, for components that use plurals or `t.rich`. */
export function nextIntlMock() {
  return {
    useLocale: () => "en",
    useTranslations: (namespace: string) => {
      if (!translators.has(namespace)) {
        translators.set(namespace, createTranslator({ locale: "en", messages: en, namespace: namespace as never }));
      }
      return translators.get(namespace);
    },
  };
}

export const ID = "11111111-1111-1111-1111-111111111111";

export function detail(over: Record<string, unknown> = {}, reportOver: Record<string, unknown> = {}) {
  return {
    id: ID,
    title: "Bhaktapur <i>monuments</i>",
    description: "Inventory",
    institution: "CAIR-Nepal",
    licence: "https://creativecommons.org/licenses/by/4.0/",
    rights_statement: "",
    contains_sensitive: false,
    contributor: "alice",
    status: "PENDING_REVIEW",
    created_at: "2026-03-01T10:00:00Z",
    rejection_reason: "",
    graph_iri: "",
    resubmission_of: null,
    validation_report: {
      conforms: true,
      parse: { ok: true, error: null, line: null },
      counts: { triples: 10, subjects: 2 },
      shacl: { violations: [] },
      namespace_errors: [],
      existing_subjects: [],
      existing_check: { ok: true, error: null },
      catalog_preview: [
        { iri: "https://x/resource/festival/1", key: "festival", label: "Indra Jatra", action: "create" },
        { iri: "https://x/resource/deity/2", key: "deity", label: "Bhairab", action: "update" },
      ],
      generated_at: null,
      ...reportOver,
    },
    events: [
      { id: "e1", from_status: "", to_status: "SUBMITTED", actor: null, note: "Uploaded", created_at: "2026-03-01T10:00:00Z" },
      { id: "e2", from_status: "SUBMITTED", to_status: "PENDING_REVIEW", actor: null, note: "", created_at: "2026-03-01T10:01:00Z" },
    ],
    ...over,
  };
}

export const existingReport = {
  existing_subjects: [
    { subject: "https://x/resource/deity/2", source: "catalog", detail: "Bhairab" },
    { subject: "https://x/resource/deity/2", source: "graph", detail: "3 triples" },
  ],
};

export function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => new Blob(["x"]) };
}
