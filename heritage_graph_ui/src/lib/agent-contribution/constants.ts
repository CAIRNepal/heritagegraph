/**
 * Constants for the agent-assisted contribution path.
 * Commands, agent ids and refs are never translated.
 */

export const HG_SKILL_REPO = "CAIRNepal/hg-skill";

/**
 * Pinned ref for the skill install. EMPTY by default (no release tag exists yet),
 * in which case the install tracks the default version (`main`).
 * When set, the command appends `@<ref>` to the repo, e.g. `CAIRNepal/hg-skill@v1.0.0`.
 */
export const HG_SKILL_REF = "";

export const AGENT_IDS = ["claude-code", "gemini-cli", "codex"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const AGENT_NAMES: Record<AgentId, string> = {
  "claude-code": "Claude Code",
  "gemini-cli": "Gemini CLI",
  codex: "Codex",
};

export type InstallScope = "project" | "global";

export interface InstallCommandOptions {
  agent: AgentId;
  scope: InstallScope;
  yes: boolean;
}

export function buildInstallCommand({
  agent,
  scope,
  yes,
}: InstallCommandOptions): string {
  const repo = HG_SKILL_REF ? `${HG_SKILL_REPO}@${HG_SKILL_REF}` : HG_SKILL_REPO;
  return `npx skills add ${repo} -a ${agent}${scope === "global" ? " -g" : ""}${yes ? " -y" : ""}`;
}

export const SKILL_NAME = "heritagegraph-contribute";

/** Backend path (relative to the API origin) for bundle upload. Single place to change. */
export const BUNDLE_UPLOAD_PATH_SEGMENTS = ["projects", "bundle-upload"] as const;

/** Upload limits mirrored from the backend. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 20;
export const ALLOWED_BUNDLE_FILES = [
  "bundle.json",
  "contribution-graph.nq",
  "provenance.ttl",
  "manifest.json",
  "evidence.json",
  "rights.json",
  "diff_report.json",
  "shacl_report.json",
] as const;
export const REQUIRED_BUNDLE_FILE = "bundle.json";

export const LICENSE_CHOICES = [
  { value: "CC-BY-4.0", label: "CC BY 4.0" },
  { value: "CC-BY-SA-4.0", label: "CC BY-SA 4.0" },
  { value: "CC-BY-NC-4.0", label: "CC BY-NC 4.0" },
  { value: "CC0-1.0", label: "CC0 1.0" },
] as const;
export const DEFAULT_LICENSE = "CC-BY-4.0";
