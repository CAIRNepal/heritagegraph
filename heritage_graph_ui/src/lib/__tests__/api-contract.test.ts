/**
 * Contract test: every backend route the UI builds through the path helpers
 * must exist in the checked-in table of Django routes
 * (fixtures/backend-routes.json).
 *
 * Regenerate the table after changing any urls.py / router registration:
 *   cd heritage_graph && DJANGO_ENV=development python scripts/dump_routes.py \
 *     > ../heritage_graph_ui/src/lib/__tests__/fixtures/backend-routes.json
 *
 * What is extracted: calls to dataApiPath / cidocApiPath / legacyDataApiPath
 * in src/ (not tests, not generated). Literal segments are kept; any other
 * argument becomes a wildcard matching one path segment.
 *
 * What it cannot see: URLs built by raw string concatenation off
 * NEXT_PUBLIC_API_URL (a second test forbids that for the resources that were
 * broken), spread/computed arguments (reported as unresolved), HTTP methods,
 * and whether a wildcard value is accepted by the backend. A wildcard also
 * matches a literal like "validate" against a `{pk}` route, which is why
 * KNOWN_MISSING is checked explicitly.
 */
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const routes: string[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures/backend-routes.json"), "utf8"),
).routes;

const PREFIX: Record<string, string> = {
  dataApiPath: "/api/v1/data",
  cidocApiPath: "/api/v1/cidoc",
  legacyDataApiPath: "/data/api",
};

/**
 * UI paths with no backend action: the UI tolerates the 404, tracked here.
 * Matched against the literal path (before wildcard matching).
 */
const KNOWN_MISSING = new Set(["/api/v1/data/merge-requests/validate"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "__generated__" || e.name === "__tests__" || e.name === "node_modules") continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

/** Split call arguments at top-level commas (ignores nested brackets/strings). */
function splitArgs(s: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === "\\") cur += s[++i] ?? "";
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

interface UiPath {
  file: string;
  pattern: string;
}

function extract(): { found: UiPath[]; unresolved: string[] } {
  const found: UiPath[] = [];
  const unresolved: string[] = [];
  const re = /\b(dataApiPath|cidocApiPath|legacyDataApiPath)\(/g;
  for (const file of walk(SRC)) {
    if (file.endsWith(`${path.sep}api-paths.ts`)) continue;
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) {
      let i = m.index! + m[0].length;
      let depth = 1;
      let quote = "";
      const start = i;
      for (; i < text.length && depth > 0; i++) {
        const c = text[i];
        if (quote) {
          if (c === "\\") i++;
          else if (c === quote) quote = "";
          continue;
        }
        if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
      }
      const inner = text.slice(start, i - 1);
      const segs: string[] = [];
      let ok = true;
      for (const a of splitArgs(inner)) {
        const lit = /^(["'`])([\s\S]*)\1$/.exec(a);
        if (lit) segs.push(lit[2].replace(/\$\{[^}]*\}/g, "*"));
        else if (a === "") continue;
        else if (a.startsWith("...")) ok = false;
        else segs.push("*");
      }
      const rel = path.relative(SRC, file);
      if (!ok) {
        unresolved.push(`${rel}: ${m[1]}(${inner})`);
        continue;
      }
      const joined = segs.join("/").replace(/^\/+|\/+$/g, "");
      found.push({ file: rel, pattern: `${PREFIX[m[1]]}/${joined}`.replace(/\/+$/, "") });
    }
  }
  return { found, unresolved };
}

const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** Route `{param}` segments and UI `*` wildcards each stand for one segment. */
function matches(uiPattern: string, route: string): boolean {
  const a = uiPattern.replace(/\/$/, "").split("/");
  const b = route.replace(/\/$/, "").split("/");
  if (a.length !== b.length) return false;
  return a.every((seg, idx) => {
    const r = b[idx];
    if (seg === "*" || /^\{\w+\}$/.test(r)) return true;
    return new RegExp(`^${esc(seg).replace(/\\\*/g, "[^/]*").replace(/\*/g, "[^/]*")}$`).test(r);
  });
}

describe("UI -> backend route contract", () => {
  const { found, unresolved } = extract();

  it("finds UI path helper calls (guards against a broken extractor)", () => {
    expect(found.length).toBeGreaterThan(20);
  });

  it("every UI-built backend path matches a registered Django route", () => {
    const missing: string[] = [];
    for (const u of found) {
      if (KNOWN_MISSING.has(u.pattern)) continue;
      if (!routes.some((r) => matches(u.pattern, r))) missing.push(`${u.file}: ${u.pattern}/`);
    }
    expect(missing).toEqual([]);
  });

  it("known-missing paths are really absent as literal routes", () => {
    for (const p of KNOWN_MISSING) {
      expect(routes).not.toContain(`${p}/`);
    }
  });

  it("does not hand-concatenate the previously broken resources", () => {
    const bad = /(merge-requests|curator-alerts|reconciled-links|project-assertion-history|data-sources)/;
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (/\$\{[^}]*(API_URL|base|API)\b[^}]*\}/.test(line) && bad.test(line)) {
          offenders.push(`${path.relative(SRC, file)}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("resolves every helper call statically (no spread arguments)", () => {
    expect(unresolved).toEqual([]);
  });
});
