/**
 * The browser check against the server's validator. parity.json is recorded
 * from validation.py by scripts/gen-validation-parity.py.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { validateTurtle } from "../validate";
import recorded from "./parity.json";

const shapes = ["generated-heritagegraph-minimal-shacl.ttl", "dataset-profile-shacl.ttl"]
  .map((name) => readFileSync(path.resolve(__dirname, "../../../../../../ontology/shapes", name), "utf8"))
  .join("\n");

/** Blank node labels differ between libraries. */
const stable = (value: string | null) => (value && !value.includes(":") ? "_:" : value);

describe("local check parity with the server", () => {
  it.each(recorded.cases)("$name", async ({ base64, server }) => {
    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    const local = await validateTurtle(bytes, recorded.rules, shapes);
    if (local.kind === "unavailable") throw new Error("the check did not run");

    if (server.verdict === "notTurtle") {
      // The browser may report an unreadable format as a syntax error instead.
      expect(local.kind).toBe("failed");
      expect(local.problem?.code === "notTurtle" || local.report?.parse.ok === false).toBe(true);
      return;
    }
    if (server.verdict === "parse") {
      expect(local.kind).toBe("failed");
      expect(local.report?.parse.ok).toBe(false);
      return;
    }
    expect(local.kind).toBe(server.verdict);
    expect(local.report?.counts).toEqual(server.counts);
    expect(
      local.report?.shacl.violations.map((v) =>
        v.focus_node ? { ...v, focus_node: stable(v.focus_node), value: stable(v.value) } : v,
      ),
    ).toEqual(server.violations);
    expect(local.report?.namespace_errors).toEqual(server.namespace_errors);
  });

  it("gives the server's line number for the syntax error fixture", async () => {
    const fixture = recorded.cases.find((c) => c.name === "fixture:syntax_error.ttl")!;
    const local = await validateTurtle(new Uint8Array(Buffer.from(fixture.base64, "base64")), recorded.rules, shapes);
    expect(local.kind === "failed" ? local.report?.parse.line : null).toBe(fixture.server.line);
  });

  it("refuses a file over the size or triple limit", async () => {
    const bytes = new Uint8Array(Buffer.from(recorded.cases[0].base64, "base64"));
    const big = await validateTurtle(bytes, { ...recorded.rules, max_bytes: 10 }, shapes);
    expect(big).toEqual({ kind: "failed", problem: { code: "tooLarge", limit: 10 } });
    const many = await validateTurtle(bytes, { ...recorded.rules, max_triples: 1 }, shapes);
    expect(many).toEqual({ kind: "failed", problem: { code: "tooManyTriples", limit: 1 } });
  });

  it("does not pass a file when the shapes cannot be read", async () => {
    await expect(validateTurtle(new Uint8Array(), recorded.rules, "<html>")).rejects.toThrow();
  });
});
