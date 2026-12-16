import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Ctx } from "./ctx.js";
import { paseoNotes, olderThan } from "../patchnotes.js";
import { ToolJobs } from "../toolJobs.js";
import { NpmLatest } from "../toolVersions.js";
import { TOOLS, buildRows, installCommand, toolOf, updateCommand, type CheckResult, type HostProvider } from "../tools.js";

type Any = Record<string, any>;
const INSTALL_MS = 15 * 60_000;

/** The script that installs or updates one npm tool on a host: npm if there is one, and the reason if not. */
export function npmScript(line: string, windows: boolean): string {
  if (windows) return `if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Write-Output "npm을 찾지 못했습니다. 이 호스트에 Node.js가 필요합니다."; exit 127 }; Write-Output "> ${line}"; ${line} 2>&1`;
  return [
    // nvm-managed Node is not on a login shell's PATH.
    '[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1',
    `if ! command -v npm >/dev/null 2>&1; then echo "npm을 찾지 못했습니다. 이 호스트에 Node.js가 필요합니다."; false; else echo "$ ${line}"; ${line} 2>&1; fi`,
  ].join("\n");
}

/**
 * Routes: AI 도구. What each host has (Claude Code, Codex, …), whether there is a newer version, and
 * installing or updating one from here. Installs run only the commands written in server/tools.ts.
 */
export async function toolsRoutes(app: FastifyInstance, { manager }: Ctx): Promise<void> {
  const jobs = new ToolJobs();
  const npm = new NpmLatest();
  /** The hosts' own answers to "is there a newer version", per host and provider, with when they were asked. */
  const checks = new Map<string, Map<string, CheckResult>>();
  let checkedAt: string | null = null;

  const providersOf = async (hostId: string): Promise<{ version: string | null; providers: HostProvider[] }> => {
    const info = (await manager.connection(hostId).daemonInfo()) as { version?: string | null; providers?: HostProvider[] };
    return { version: info.version ?? null, providers: info.providers ?? [] };
  };

  async function view() {
    const latest = (await paseoNotes().catch(() => null))?.latest ?? null;
    const hosts = await Promise.all(
      manager.hosts().map(async (h) => {
        const base = { hostId: h.id, label: h.label, online: h.status === "online" };
        if (!base.online) return { ...base, paseo: null, tools: [], error: null as string | null };
        try {
          const info = await Promise.race([providersOf(h.id), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("호스트가 대답하지 않습니다.")), 10_000))]);
          const npmLatest = new Map<string, string>();
          for (const t of TOOLS) {
            const v = npm.peek(t.npm);
            if (v) npmLatest.set(t.npm, v);
          }
          return {
            ...base,
            paseo: { version: info.version, latest, behind: olderThan(info.version, latest) },
            tools: buildRows(info.providers, checks.get(h.id) ?? new Map(), npmLatest, jobs.latestOf(h.id)),
            error: null as string | null,
          };
        } catch (error) {
          return { ...base, paseo: null, tools: [], error: (error as Error).message };
        }
      }),
    );
    return { hosts, checkedAt };
  }

  /** Asks each online host (a few at a time) whether its providers have a newer version, and npm for the tools it cannot ask. */
  async function check(hostIds: string[]): Promise<void> {
    await Promise.all(TOOLS.map((t) => npm.get(t.npm)));
    for (const hostId of hostIds) {
      let providers: HostProvider[];
      try {
        providers = (await providersOf(hostId)).providers;
      } catch {
        continue;
      }
      const next = new Map<string, CheckResult>();
      const todo = providers.filter((p) => p.available && p.canUpdate);
      const worker = async () => {
        for (let p = todo.shift(); p; p = todo.shift()) {
          const r = (await Promise.race([manager.connection(hostId).maintain("check", p.provider), new Promise((res) => setTimeout(() => res(null), 25_000))]).catch(() => null)) as Any | null;
          if (r?.status) next.set(p.provider, { status: r.status, versions: r.versions });
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      checks.set(hostId, next);
    }
    checkedAt = new Date().toISOString();
  }

  app.get("/api/tools", async () => view());
  app.post("/api/tools/check", async (request) => {
    const { hostId } = z.object({ hostId: z.string().min(1).max(100).optional() }).parse(request.body ?? {});
    const online = manager.hosts().filter((h) => h.status === "online" && (!hostId || h.id === hostId));
    await check(online.map((h) => h.id));
    return view();
  });
  app.get("/api/tool-jobs", async () => ({ jobs: jobs.list() }));

  /** Starts an install or an update of one tool on one host. */
  const action = (kind: "install" | "update") =>
    async (request: FastifyRequest) => {
      const { hostId, tool } = request.params as Record<string, string>;
      const host = manager.hosts().find((h) => h.id === hostId);
      if (!host || host.status !== "online") throw Object.assign(new Error("호스트가 연결되어 있지 않습니다."), { statusCode: 409, code: "host_offline" });
      const conn = manager.connection(hostId);
      const { providers } = await providersOf(hostId);
      const p = providers.find((x) => x.provider === tool);
      if (!p) throw Object.assign(new Error("이 호스트가 모르는 도구입니다."), { statusCode: 404 });
      const def = toolOf(tool);
      let run;
      if (kind === "install") {
        if (!def) throw Object.assign(new Error("허브가 설치할 수 없는 도구입니다. 설치 방법은 해당 도구의 문서를 보세요."), { statusCode: 400, code: "not_installable" });
        if (p.available) throw Object.assign(new Error("이미 설치되어 있습니다."), { statusCode: 409, code: "already_installed" });
        const script = npmScript(installCommand(def), conn.isWindows);
        run = async (output: (t: string) => void) => {
          const r = await conn.runScript(script, { marker: `__HUB_${randomBytes(6).toString("hex")}__`, timeoutMs: INSTALL_MS, onOutput: output });
          if (r.code !== 0) throw new Error(r.code === null ? "시간이 너무 오래 걸려 멈췄습니다. 호스트에서 확인해 주세요." : `설치하지 못했습니다 (종료 코드 ${r.code}). 아래 출력을 보세요.`);
          // The host looks for the tool again, so it shows as installed.
          await conn.refreshProviders().catch(() => undefined);
          return "설치했습니다.";
        };
      } else {
        if (!p.available) throw Object.assign(new Error("설치되어 있지 않아 업데이트할 수 없습니다."), { statusCode: 409, code: "not_installed" });
        if (p.canUpdate) {
          run = async (output: (t: string) => void) => {
            const message = await conn.updateProviderAndWait(tool, { timeoutMs: INSTALL_MS, onOutput: output });
            await conn.refreshProviders().catch(() => undefined);
            return message || "업데이트했습니다.";
          };
        } else if (def) {
          const script = npmScript(updateCommand(def), conn.isWindows);
          run = async (output: (t: string) => void) => {
            const r = await conn.runScript(script, { marker: `__HUB_${randomBytes(6).toString("hex")}__`, timeoutMs: INSTALL_MS, onOutput: output });
            if (r.code !== 0) throw new Error(r.code === null ? "시간이 너무 오래 걸려 멈췄습니다. 호스트에서 확인해 주세요." : `업데이트하지 못했습니다 (종료 코드 ${r.code}). 아래 출력을 보세요.`);
            await conn.refreshProviders().catch(() => undefined);
            return "업데이트했습니다.";
          };
        } else throw Object.assign(new Error("허브가 업데이트할 수 없는 도구입니다."), { statusCode: 400, code: "not_updatable" });
      }
      request.log.warn({ hostId, tool, kind, ip: request.ip }, "tool install/update started from the hub");
      const job = jobs.start({ hostId, tool, kind, run });
      checks.get(hostId)?.delete(tool);
      return { job };
    };
  app.post("/api/hosts/:hostId/tools/:tool/install", action("install"));
  app.post("/api/hosts/:hostId/tools/:tool/update", action("update"));
}
