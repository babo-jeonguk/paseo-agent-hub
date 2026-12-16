import { createContext } from "react";
import { api, type AttachedFile } from "../../api";

/** Which agent the timeline belongs to, for loading attached images. */
export const AgentCtx = createContext<{ hostId: string; agentId: string; /** a sub-agent's conversation: nothing to send or rewind here */ readOnly?: boolean } | null>(null);

/** What the hub remembers of a message's pictures and files; lookups from all visible messages go in one request. */
export type SentAttachments = { thumbs: string[]; files: AttachedFile[] };
const attachedCache = new Map<string, Promise<SentAttachments>>();

let attachedQueue: Array<{ id: string; resolve: (v: SentAttachments) => void }> = [];

export function attachedFor(id: string): Promise<SentAttachments> {
  let hit = attachedCache.get(id);
  if (!hit) {
    hit = new Promise((resolve) => {
      attachedQueue.push({ id, resolve });
      if (attachedQueue.length === 1)
        setTimeout(() => {
          const batch = attachedQueue;
          attachedQueue = [];
          api
            .thumbs(batch.map((b) => b.id))
            .then((r) => batch.forEach((b) => b.resolve({ thumbs: r.thumbs[b.id] ?? [], files: r.files?.[b.id] ?? [] })))
            .catch(() => batch.forEach((b) => b.resolve({ thumbs: [], files: [] })));
        }, 30);
    });
    attachedCache.set(id, hit);
  }
  return hit;
}

