/**
 * The AI tools a host can have (Claude Code, Codex, …): what the hub knows about installing them,
 * and the rows the 'AI 도구' page shows for a host. The hub installs only what is listed here, with
 * commands written here: the browser sends a tool's id, never a command.
 */
import { olderThan } from "./patchnotes.js";

export interface ToolDef {
  /** Paseo's provider id. */
  id: string;
  label: string;
  /** The npm package that installs it (`npm install -g`). */
  npm: string;
  /** Where its own install page is. */
  docs: string;
}

export const TOOLS: ToolDef[] = [
  { id: "claude", label: "Claude Code", npm: "@anthropic-ai/claude-code", docs: "https://code.claude.com/docs/en/setup" },
  { id: "codex", label: "Codex", npm: "@openai/codex", docs: "https://developers.openai.com/codex/cli" },
  { id: "opencode", label: "OpenCode", npm: "opencode-ai", docs: "https://opencode.ai/docs/" },
  { id: "copilot", label: "GitHub Copilot", npm: "@github/copilot", docs: "https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli" },
  { id: "pi", label: "Pi", npm: "@mariozechner/pi-coding-agent", docs: "https://pi.dev/docs/latest/quickstart" },
  { id: "omp", label: "Oh My Pi", npm: "@oh-my-pi/pi-coding-agent", docs: "https://github.com/can1357/oh-my-pi#install" },
  { id: "qwen-code", label: "Qwen Code", npm: "@qwen-code/qwen-code", docs: "https://github.com/QwenLM/qwen-code" },
];

/** Names of providers the hub shows but cannot install. */
const OTHER_LABELS: Record<string, string> = { antigravity: "Antigravity", grok: "Grok", kiro: "Kiro", muse: "Muse", mcodex: "mcodex" };

export const toolOf = (id: string): ToolDef | undefined => TOOLS.find((t) => t.id === id);

/** The line that installs a tool, as it is run (and shown before it is run). */
export const installCommand = (t: ToolDef): string => `npm install -g ${t.npm}`;
/** The line that brings a tool to its newest version when the host's own updater cannot. */
export const updateCommand = (t: ToolDef): string => `npm install -g ${t.npm}@latest`;

/** "v2.4.2", "2.1.336 (Claude Code)", "codex-cli 0.174.0" -> "2.4.2" / "2.1.336" / "0.174.0". */
export function versionOf(label: string | null | undefined): string | null {
  return label?.match(/\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?/)?.[0] ?? null;
}

export type UpdateState = "available" | "current" | "unknown";

export interface JobView {
  id: string;
  hostId: string;
  tool: string;
  kind: "install" | "update";
  status: "running" | "succeeded" | "failed";
  /** The last of what the install printed. */
  output: string;
  message: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ToolRow {
  id: string;
  label: string;
  installed: boolean;
  version: string | null;
  /** The newest version, when known (the host's own check, or npm's). */
  latest: string | null;
  update: UpdateState;
  /** Who updates it: Paseo on the host (its own updater), or the hub with npm; null when it cannot be done from here. */
  updateVia: "daemon" | "npm" | null;
  canInstall: boolean;
  /** The line shown before installing or updating, so nobody runs what they have not seen. */
  installLine: string | null;
  updateLine: string | null;
  docs: string | null;
  job: JobView | null;
}

export interface HostProvider {
  provider: string;
  available: boolean;
  version: string | null;
  canUpdate: boolean;
}
export interface CheckResult {
  status: "current" | "available" | "unknown" | "error";
  versions?: string[];
}

/**
 * The rows for one host: every provider it reports, the ones the hub knows first (in the catalog's
 * order). `checks` are the hosts' own answers to "is there a newer version"; `npmLatest` is npm's
 * newest version of a tool's package, used when the host cannot say.
 */
export function buildRows(providers: HostProvider[], checks: Map<string, CheckResult>, npmLatest: Map<string, string>, jobs: Map<string, JobView>): ToolRow[] {
  const known = TOOLS.map((t) => t.id);
  const order = (id: string) => (known.includes(id) ? known.indexOf(id) : known.length);
  return [...providers]
    .sort((a, b) => order(a.provider) - order(b.provider) || a.provider.localeCompare(b.provider))
    .map((p): ToolRow => {
      const def = toolOf(p.provider);
      const version = versionOf(p.version);
      const check = checks.get(p.provider);
      const updateVia: ToolRow["updateVia"] = p.available ? (p.canUpdate ? "daemon" : def ? "npm" : null) : null;
      let latest: string | null = null;
      let update: UpdateState = "unknown";
      if (p.available && check && check.status !== "error" && check.status !== "unknown") {
        update = check.status === "available" ? "available" : "current";
        latest = check.status === "available" ? (check.versions?.[0] ?? null) : version;
      } else if (p.available && def && version && npmLatest.has(def.npm)) {
        latest = npmLatest.get(def.npm)!;
        update = olderThan(version, latest) ? "available" : "current";
      }
      return {
        id: p.provider,
        label: def?.label ?? OTHER_LABELS[p.provider] ?? p.provider,
        installed: p.available,
        version,
        latest,
        update,
        updateVia,
        canInstall: !p.available && Boolean(def),
        installLine: def ? installCommand(def) : null,
        updateLine: p.canUpdate ? "호스트의 업데이트 기능으로" : def ? updateCommand(def) : null,
        docs: def?.docs ?? null,
        job: jobs.get(p.provider) ?? null,
      };
    });
}
