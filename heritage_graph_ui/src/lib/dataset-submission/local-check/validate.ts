/**
 * The server's upload checks, run in the browser.
 *
 * Mirrors heritage_graph/apps/dataset_submissions/validation.py and turtle.py:
 * size, Turtle parse, triple count, resource namespace and SHACL. The parity
 * test (__tests__/parity.test.ts) holds the two together. The server still
 * checks every upload; records that already exist and the catalog preview need
 * the database and are only checked there.
 */
import { DataFactory, Parser, Store, type Quad, type Term } from "n3";
import SHACLValidator from "rdf-validate-shacl";

import type { NamespaceError, ShaclViolation, ValidationReportData } from "../types";
import type { CheckStage, LocalCheckResult, UploadRules } from "./types";

const PLATFORM_NS = "https://cair-nepal.org/heritagegraph/";
const SH = "http://www.w3.org/ns/shacl#";
/** Whitespace (as Python's `\s` sees it), controls and the RFC 3987 "unwise" set. */
// eslint-disable-next-line no-control-regex -- control characters are part of the rule
const BAD_IRI_CHARS = /[\u0000-\u0020\u007f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000<>"{}|\\^`]/;

/*
 * The server's parser lets characters into an IRI that the Turtle grammar (and
 * n3) forbid, such as spaces in a web address. Such a file is parsed again with
 * those characters stood in for by private-use ones, which are put back after.
 */
const STAND_IN = 0xe000;
/** Strings, comments and escapes are matched so that only real IRIs are changed. */
const TOKENS =
  /"""(?:[^"\\]|\\[\s\S]|"(?!""))*"""|'''(?:[^'\\]|\\[\s\S]|'(?!''))*'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|#[^\n]*|\\.|<([^<>\n]*)>/g;
// eslint-disable-next-line no-control-regex -- control characters are part of the rule
const FORBIDDEN_IN_IRI = /\\u([0-9a-fA-F]{4})|[\u0000-\u0020"{}|^`]/g;

function standIn(text: string): string {
  return text.replace(TOKENS, (token: string, iri: string | undefined) => {
    if (iri === undefined) return token;
    const safe = iri.replace(FORBIDDEN_IN_IRI, (found: string, hex: string | undefined) => {
      const code = hex ? parseInt(hex, 16) : found.charCodeAt(0);
      return code < 0x80 ? String.fromCharCode(STAND_IN + code) : found;
    });
    return `<${safe}>`;
  });
}

function restore<T extends Term>(term: T): T {
  if (term.termType !== "NamedNode" || !/[\ue000-\ue07f]/.test(term.value)) return term;
  const value = term.value.replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - STAND_IN));
  return DataFactory.namedNode(value) as T;
}

/** Throws n3's error, with the line number, when the text is not Turtle. */
function parseData(text: string): Quad[] {
  // Relative IRIs must resolve to something outside the resource namespace.
  const options = { format: "text/turtle", baseIRI: "file:///upload/" };
  try {
    return new Parser(options).parse(text);
  } catch (error) {
    // How n3 reports an IRI it will not read.
    if (!(error as Error).message.startsWith('Unexpected "<')) throw error;
    return new Parser(options)
      .parse(standIn(text))
      .map((q) => DataFactory.quad(restore(q.subject), restore(q.predicate), restore(q.object)));
  }
}

function localName(iri: string): string {
  return iri.replace(/[/#]+$/, "").split(/[#/]/).pop() ?? iri;
}

/** Name the non-Turtle format the content obviously is, else null. */
function sniffNotTurtle(text: string): string | null {
  const head = text.slice(0, 4096).trimStart().toLowerCase();
  if (head.startsWith("<?xml") || head.startsWith("<rdf:rdf")) return "RDF/XML";
  if (head.startsWith("{")) return "JSON-LD (or TriG)";
  if (head.startsWith("[")) {
    // "[" also opens a Turtle blank-node subject; only JSON is refused.
    try {
      JSON.parse(text);
      return "JSON-LD";
    } catch {
      return null;
    }
  }
  return null;
}

function emptyReport(): ValidationReportData {
  return {
    conforms: false,
    parse: { ok: false, error: null, line: null },
    counts: { triples: 0, subjects: 0 },
    shacl: { violations: [] },
    namespace_errors: [],
    existing_subjects: [],
    catalog_preview: [],
    generated_at: null,
  };
}

function parseFailure(error: string, line: number | null): LocalCheckResult {
  const report = emptyReport();
  report.parse = { ok: false, error, line };
  return { kind: "failed", report };
}

/** Line of the first byte that is not UTF-8. */
function badUtf8Line(bytes: Uint8Array): number {
  let line = 1;
  let start = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let i = 0; i <= bytes.length; i += 1) {
    if (i === bytes.length || bytes[i] === 10) {
      try {
        decoder.decode(bytes.subarray(start, i));
      } catch {
        return line;
      }
      start = i + 1;
      line += 1;
    }
  }
  return line;
}

/** Rewrite alias namespaces to the platform's own, as the server does before checking. */
function canonical<T extends Term>(term: T, aliases: string[]): T {
  if (term.termType !== "NamedNode") return term;
  const alias = aliases.find((a) => term.value.startsWith(a));
  return alias ? (DataFactory.namedNode(PLATFORM_NS + term.value.slice(alias.length)) as T) : term;
}

function namespaceErrors(subjects: Term[], resourceNs: string): NamespaceError[] {
  const errors: NamespaceError[] = [];
  const named = subjects.filter((s) => s.termType !== "BlankNode");
  for (const subject of named.sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))) {
    const iri = subject.value;
    let message = "";
    if (subject.termType !== "NamedNode") message = "Subject is not an IRI";
    else if (!iri.startsWith(resourceNs) || iri.length === resourceNs.length) {
      message = `Subject is outside the HeritageGraph resource namespace ${resourceNs}`;
    } else if (BAD_IRI_CHARS.test(iri)) {
      message =
        'Subject IRI contains a character that is not allowed (whitespace, control characters, backslash or any of < > " { } | ^ `)';
    }
    if (message) errors.push({ subject: iri, message });
  }
  return errors;
}

/** Throws when the shapes cannot be read; the caller reports the check as unavailable. */
export function parseShapes(text: string): Store {
  const shapes = new Store(new Parser({ format: "text/turtle" }).parse(text));
  if (shapes.countQuads(null, null, DataFactory.namedNode(`${SH}NodeShape`), null) === 0) {
    throw new Error("No SHACL shapes found");
  }
  return shapes;
}

async function shaclViolations(data: Store, shapes: Store): Promise<ShaclViolation[]> {
  const validator = new SHACLValidator(shapes);
  // The engine stops re-testing a node against a shape after 50 times and then
  // counts it as passing; a class IRI shared by many records is tested once per
  // record, so that limit would hide violations.
  validator.validationEngine.maxNodeChecks = 0;
  const outcome = await validator.validate(data);
  if (validator.validationEngine.validationError) throw validator.validationEngine.validationError;

  const found = new Map<string, ShaclViolation>();
  for (const result of outcome.results) {
    const focus = result.focusNode?.value ?? null;
    const path = result.path?.value ?? null;
    const component = result.sourceConstraintComponent?.value ?? "";
    const key = JSON.stringify([focus, path, component]);
    if (found.has(key)) continue;
    const source = result.sourceShape;
    const declared = source
      ? shapes.getObjects(source as Term, DataFactory.namedNode(`${SH}message`), null)[0]?.value
      : undefined;
    let message: string;
    if (component === `${SH}MinCountConstraintComponent` && path) {
      message = `Missing required property ${localName(path)}`;
    } else if (declared) {
      message = declared;
    } else if (component === `${SH}NodeKindConstraintComponent` && source) {
      // pyshacl's own wording.
      const kind = shapes.getObjects(source as Term, DataFactory.namedNode(`${SH}nodeKind`), null)[0]?.value;
      message = `Value is not of Node Kind sh:${localName(kind ?? "")}`;
    } else {
      message = result.message[0]?.value ?? "Constraint violated";
    }
    found.set(key, {
      focus_node: focus,
      path,
      message,
      severity: result.severity ? localName(result.severity.value) : "Violation",
      value: result.value?.value ?? null,
    });
  }
  if (!outcome.conforms && found.size === 0) throw new Error("Non-conformance without any result");
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...found.values()].sort(
    (a, b) => compare(a.focus_node ?? "", b.focus_node ?? "") || compare(a.path ?? "", b.path ?? ""),
  );
}

export async function validateTurtle(
  bytes: Uint8Array,
  rules: UploadRules,
  shapesText: string,
  onStage: (stage: CheckStage) => void = () => {},
): Promise<LocalCheckResult> {
  if (bytes.length > rules.max_bytes) {
    return { kind: "failed", problem: { code: "tooLarge", limit: rules.max_bytes } };
  }
  const shapes = parseShapes(shapesText);

  onStage("parsing");
  // The server's parser does not accept a byte order mark.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return parseFailure("The file starts with a byte order mark; save it as UTF-8 without one", 1);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return parseFailure("File is not valid UTF-8 text", badUtf8Line(bytes));
  }
  const format = sniffNotTurtle(text);
  if (format) return { kind: "failed", problem: { code: "notTurtle", format } };

  let quads: Quad[];
  try {
    quads = parseData(text);
  } catch (error) {
    const line = (error as { context?: { line?: number } }).context?.line ?? null;
    return parseFailure((error as Error).message.replace(/ on line \d+\.?$/, ""), line);
  }

  const data = new Store();
  for (const quad of quads) {
    data.addQuad(
      canonical(quad.subject, rules.accepted_namespaces),
      canonical(quad.predicate, rules.accepted_namespaces),
      canonical(quad.object, rules.accepted_namespaces),
    );
    if (data.size > rules.max_triples) {
      return { kind: "failed", problem: { code: "tooManyTriples", limit: rules.max_triples } };
    }
  }
  const subjects = data.getSubjects(null, null, null);
  const report = emptyReport();
  report.parse = { ok: true, error: null, line: null };
  report.counts = { triples: data.size, subjects: subjects.length };
  report.namespace_errors = namespaceErrors(subjects, rules.resource_ns);

  onStage("shapes");
  report.shacl.violations = await shaclViolations(data, shapes);
  report.conforms = report.shacl.violations.length === 0 && report.namespace_errors.length === 0;
  return { kind: report.conforms ? "passed" : "failed", report };
}
