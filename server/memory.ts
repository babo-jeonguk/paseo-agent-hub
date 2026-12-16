import { readFileSync } from "node:fs";

let cached: number | null | undefined;

/** The memory limit of the container this process runs in (cgroup v2 or v1), or null when there is none. */
export function memoryLimitBytes(): number | null {
  if (cached !== undefined) return cached;
  cached = null;
  for (const file of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const n = Number(readFileSync(file, "utf8").trim());
      // "max" is NaN; a v1 "no limit" is a number near 2^63.
      if (Number.isFinite(n) && n > 0 && n < 2 ** 50) {
        cached = n;
        break;
      }
    } catch {
      /* not in a container, or another cgroup layout */
    }
  }
  return cached;
}

/**
 * Whether a body of `bytes` can be held in memory now without risking the container's limit: holding
 * it takes about twice its size for a moment (measured: a 100 MB file peaked 170 MB above before).
 * No limit, no worry.
 */
export function roomFor(bytes: number, rss = process.memoryUsage().rss, limit = memoryLimitBytes()): boolean {
  if (!limit) return true;
  return rss + bytes * 2 <= limit * 0.9;
}
