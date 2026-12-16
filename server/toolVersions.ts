/** The newest version of an npm package, for tools whose host cannot say; remembered for a while. */
const TTL_MS = 15 * 60_000;

export class NpmLatest {
  private readonly seen = new Map<string, { at: number; version: string | null }>();

  constructor(
    private readonly fetchJson: (url: string) => Promise<unknown> = async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`npm ${r.status}`);
      return r.json();
    },
    private readonly now: () => number = Date.now,
  ) {}

  /** What is remembered of a package, without asking npm. */
  peek(pkg: string): string | null {
    return this.seen.get(pkg)?.version ?? null;
  }

  /** The package's `latest` version, or null when npm cannot be reached or has no such package. */
  async get(pkg: string): Promise<string | null> {
    const hit = this.seen.get(pkg);
    if (hit && this.now() - hit.at < TTL_MS) return hit.version;
    let version: string | null = null;
    try {
      const body = (await this.fetchJson(`https://registry.npmjs.org/${pkg.replace("/", "%2F")}/latest`)) as { version?: unknown };
      version = typeof body.version === "string" ? body.version : null;
    } catch {
      /* offline, or an unknown package: remembered as unknown for a short while below */
    }
    // A failure is remembered too, for a minute only, so a dead network does not make every page wait.
    this.seen.set(pkg, { at: version ? this.now() : this.now() - TTL_MS + 60_000, version });
    return version;
  }
}
