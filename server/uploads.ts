/**
 * Files the user dragged into a chat. The hub hands the bytes to the agent's host (Paseo's file
 * upload), which stores them and returns an `uploaded_file` attachment. The browser only ever sends
 * the id of such a file when it sends the message, so what reaches an agent is always something
 * this hub uploaded for that agent, never a path typed by a client.
 */
import type { UploadedFile } from "./stores.js";

const TTL_MS = 12 * 3_600_000;
const MAX_KEPT = 500;

/** A file name that is safe to show and to store: no folders, no control characters, bounded length. */
export function safeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  if (!clean) return "file";
  if (Buffer.byteLength(clean) <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : "";
  let stem = clean.slice(0, clean.length - ext.length);
  while (Buffer.byteLength(stem + ext) > 120) stem = stem.slice(0, -1);
  return stem + ext;
}

/** A MIME type as sent by the browser, or the generic one. */
export function safeMime(raw: string | undefined): string {
  return raw && /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(raw) && raw.length <= 100 ? raw.toLowerCase() : "application/octet-stream";
}

export class UploadRegistry {
  private readonly files = new Map<string, { file: UploadedFile; at: number }>();
  private key = (hostId: string, agentId: string, id: string) => `${hostId}:${agentId}:${id}`;

  add(hostId: string, agentId: string, file: UploadedFile, now = Date.now()): void {
    this.forgetOld(now);
    this.files.set(this.key(hostId, agentId, file.id), { file, at: now });
    while (this.files.size > MAX_KEPT) this.files.delete(this.files.keys().next().value as string);
  }

  /** The uploads behind these ids for this agent, in order; throws (400) when one is unknown or too old. */
  resolve(hostId: string, agentId: string, ids: string[], now = Date.now()): UploadedFile[] {
    this.forgetOld(now);
    return ids.map((id) => {
      const hit = this.files.get(this.key(hostId, agentId, id));
      if (!hit) throw Object.assign(new Error("올린 파일을 찾을 수 없습니다. 다시 올려 주세요."), { statusCode: 400, code: "upload_gone" });
      return hit.file;
    });
  }

  private forgetOld(now: number): void {
    for (const [k, v] of this.files) if (now - v.at > TTL_MS) this.files.delete(k);
  }
}
