/**
 * What is attached to each chat's message while it is being written: pictures, and files that are
 * uploading or uploaded. It lives for the whole page, not in the message box, so leaving a chat
 * neither cancels an upload nor loses what was attached; coming back shows it as it is. Files that
 * finished uploading are also kept for a reload (sessionStorage, as long as the hub remembers them).
 */
import type { UploadedInfo } from "../../api";
import { MAX_FILES, MAX_FILE_BYTES } from "../../attach";
import type { Prepared } from "../../images";

export type Attached = {
  key: string;
  name: string;
  size: number;
  /** The file itself while this page has it (a file restored after a reload has no bytes to try again with). */
  file?: File;
  /** waiting for the one before it, going to the hub / the host, ready to send, or failed */
  state: "waiting" | "uploading" | "done" | "error";
  sent: number;
  info?: UploadedInfo;
  error?: string;
};

export type Draft = { files: Attached[]; images: Prepared[]; original: boolean };
export type Uploader = (hostId: string, agentId: string, file: File, onProgress: (sent: number) => void) => { done: Promise<UploadedInfo>; abort: () => void };
type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const EMPTY: Draft = { files: [], images: [], original: false };
/** The hub forgets uploaded files after 12 hours (server/uploads.ts); a day-old note would only mislead. */
const KEEP_MS = 11 * 3_600_000;

export class DraftStore {
  private drafts = new Map<string, Draft>();
  private listeners = new Set<() => void>();
  private restored = new Set<string>();
  private chats = new Map<string, { hostId: string; agentId: string }>();
  /** Per chat: what is still wanted (a file taken out while it waits is skipped), the calls in flight, the line to wait in. */
  private wanted = new Map<string, Set<string>>();
  private flying = new Map<string, Map<string, () => void>>();
  private queues = new Map<string, Promise<void>>();
  private next = 1;

  constructor(
    private readonly upload: Uploader,
    private readonly kv: KV | null = null,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** The draft of a chat; the same object until it changes. */
  get = (chat: string): Draft => {
    if (!this.restored.has(chat)) this.restore(chat);
    return this.drafts.get(chat) ?? EMPTY;
  };
  private set(chat: string, change: (d: Draft) => Draft): void {
    const before = this.get(chat);
    const after = change(before);
    if (after === before) return;
    if (after.files.length || after.images.length || after.original) this.drafts.set(chat, after);
    else this.drafts.delete(chat);
    this.remember(chat);
    this.emit();
  }
  private patchFile(chat: string, key: string, p: Partial<Attached>): void {
    this.set(chat, (d) => ({ ...d, files: d.files.map((f) => (f.key === key ? { ...f, ...p } : f)) }));
  }

  // ---- pictures --------------------------------------------------------------------------------
  setImages(chat: string, change: (list: Prepared[]) => Prepared[]): void {
    this.set(chat, (d) => ({ ...d, images: change(d.images) }));
  }
  setOriginal(chat: string, on: boolean): void {
    this.set(chat, (d) => (d.original === on ? d : { ...d, original: on }));
  }
  clearImages(chat: string): void {
    this.set(chat, (d) => ({ ...d, images: [], original: false }));
  }

  // ---- files -----------------------------------------------------------------------------------
  /** Starts uploading these files for a chat; returns what could not be taken (too big, over the limit). */
  addFiles(chat: string, to: { hostId: string; agentId: string }, files: File[]): { tooBig: string[]; extra: number } {
    this.chats.set(chat, to);
    const skipped = { tooBig: [] as string[], extra: 0 };
    let room = MAX_FILES - this.get(chat).files.length;
    const fresh: Attached[] = [];
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) skipped.tooBig.push(file.name);
      else if (room <= 0) skipped.extra++;
      else {
        room--;
        fresh.push({ key: `f${this.next++}`, name: file.name, size: file.size, file, state: "waiting", sent: 0 });
      }
    }
    if (fresh.length) {
      const wanted = this.wanted.get(chat) ?? new Set<string>();
      for (const a of fresh) wanted.add(a.key);
      this.wanted.set(chat, wanted);
      this.set(chat, (d) => ({ ...d, files: [...d.files, ...fresh] }));
      for (const a of fresh) this.run(chat, a.key);
    }
    return skipped;
  }

  private run(chat: string, key: string): void {
    const to = this.chats.get(chat);
    if (!to) return;
    const line = (this.queues.get(chat) ?? Promise.resolve()).then(async () => {
      const a = this.get(chat).files.find((f) => f.key === key);
      if (!a?.file || !this.wanted.get(chat)?.has(key)) return;
      this.patchFile(chat, key, { state: "uploading", sent: 0, error: undefined });
      const up = this.upload(to.hostId, to.agentId, a.file, (sent) => this.patchFile(chat, key, { sent }));
      const flying = this.flying.get(chat) ?? new Map<string, () => void>();
      this.flying.set(chat, flying);
      flying.set(key, up.abort);
      try {
        const info = await up.done;
        if (this.wanted.get(chat)?.has(key)) this.patchFile(chat, key, { state: "done", info, sent: a.size });
      } catch (e) {
        if (!(e as { aborted?: boolean }).aborted) this.patchFile(chat, key, { state: "error", error: (e as Error).message });
      } finally {
        flying.delete(key);
      }
    });
    this.queues.set(chat, line);
  }

  removeFile(chat: string, key: string): void {
    this.wanted.get(chat)?.delete(key);
    this.flying.get(chat)?.get(key)?.();
    this.set(chat, (d) => ({ ...d, files: d.files.filter((f) => f.key !== key) }));
  }
  retryFile(chat: string, key: string): void {
    const a = this.get(chat).files.find((f) => f.key === key);
    if (!a?.file) return;
    (this.wanted.get(chat) ?? this.wanted.set(chat, new Set()).get(chat)!).add(key);
    this.patchFile(chat, key, { state: "waiting", sent: 0, error: undefined });
    this.run(chat, key);
  }
  /** After sending: the files are with the message now. Uploads still going are left alone unless `cancel`. */
  clearFiles(chat: string, cancel = false): void {
    if (cancel) for (const abort of this.flying.get(chat)?.values() ?? []) abort();
    this.wanted.get(chat)?.clear();
    this.set(chat, (d) => ({ ...d, files: [] }));
  }
  /** The hub no longer knows the uploaded files (it restarted, or it has been too long): they have to go up again. */
  expireDone(chat: string, message: string): void {
    this.set(chat, (d) => ({ ...d, files: d.files.map((f) => (f.state === "done" ? { ...f, state: "error" as const, error: message, info: undefined } : f)) }));
  }

  // ---- what the page shows ---------------------------------------------------------------------
  /** "" when nothing is uploading for the chat, else how far along (for a card: 📎 올리는 중 40%). */
  badge = (chat: string): string => {
    const files = this.get(chat).files.filter((f) => f.state === "waiting" || f.state === "uploading");
    if (!files.length) return "";
    const total = files.reduce((n, f) => n + f.size, 0);
    const sent = files.reduce((n, f) => n + Math.min(f.sent, f.size), 0);
    // In steps of 5, so a card is not redrawn for every packet.
    return `${Math.min(99, Math.floor((sent / Math.max(1, total)) * 20) * 5)}%`;
  };
  anyBusy(): boolean {
    for (const d of this.drafts.values()) if (d.files.some((f) => f.state === "waiting" || f.state === "uploading")) return true;
    return false;
  }

  // ---- a reload --------------------------------------------------------------------------------
  private storageKey = (chat: string) => `agent-hub:draft-files:${chat}`;
  private remember(chat: string): void {
    if (!this.kv) return;
    const done = this.get(chat).files.flatMap((f) => (f.state === "done" && f.info ? [{ name: f.name, size: f.size, info: f.info }] : []));
    try {
      if (done.length) this.kv.setItem(this.storageKey(chat), JSON.stringify({ at: this.now(), files: done }));
      else this.kv.removeItem(this.storageKey(chat));
    } catch {
      /* storage full or blocked */
    }
  }
  private restore(chat: string): void {
    this.restored.add(chat);
    if (!this.kv) return;
    try {
      const raw = this.kv.getItem(this.storageKey(chat));
      if (!raw) return;
      const saved = JSON.parse(raw) as { at: number; files: Array<{ name: string; size: number; info: UploadedInfo }> };
      if (this.now() - saved.at > KEEP_MS) return void this.kv.removeItem(this.storageKey(chat));
      const files = saved.files.map((f): Attached => ({ key: `f${this.next++}`, name: f.name, size: f.size, state: "done", sent: f.size, info: f.info }));
      if (files.length) this.drafts.set(chat, { ...EMPTY, files });
    } catch {
      /* not ours, or damaged */
    }
  }
}
