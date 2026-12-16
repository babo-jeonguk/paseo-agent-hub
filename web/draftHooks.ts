import { useSyncExternalStore } from "react";
import { uploadFile } from "./api";
import { DraftStore, type Attached } from "./drafts";
import type { Prepared } from "./images";

/** One store for the page: what is attached to each chat outlives the message box that shows it. */
export const drafts = new DraftStore(uploadFile, typeof sessionStorage === "undefined" ? null : sessionStorage);
// Closing or reloading the page would cut an upload off.
if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (e) => {
    if (drafts.anyBusy()) e.preventDefault();
  });

export const chatKey = (hostId: string, agentId: string) => `${hostId}:${agentId}`;

/** The files attached to a chat's message: shared with every message box of that chat, kept while you are elsewhere. */
export function useFileUploads(hostId: string, agentId: string) {
  const chat = chatKey(hostId, agentId);
  const { files: items } = useSyncExternalStore(drafts.subscribe, () => drafts.get(chat));
  return {
    items,
    add: (files: File[]) => drafts.addFiles(chat, { hostId, agentId }, files),
    remove: (key: string) => drafts.removeFile(chat, key),
    retry: (a: Attached) => drafts.retryFile(chat, a.key),
    /** After sending: the files went with the message. */
    clear: () => drafts.clearFiles(chat),
    /** The hub forgot them: they have to go up again. */
    expire: (message: string) => drafts.expireDone(chat, message),
    /** some file has not arrived yet */
    busy: items.some((i) => i.state === "waiting" || i.state === "uploading"),
    failed: items.some((i) => i.state === "error"),
    ids: items.flatMap((i) => (i.state === "done" && i.info ? [i.info.id] : [])),
  };
}

/** The pictures attached to a chat's message, kept the same way. */
export function useDraftPictures(hostId: string, agentId: string) {
  const chat = chatKey(hostId, agentId);
  const { images, original } = useSyncExternalStore(drafts.subscribe, () => drafts.get(chat));
  return {
    images,
    original,
    setImages: (change: (list: Prepared[]) => Prepared[]) => drafts.setImages(chat, change),
    setOriginal: (on: boolean) => drafts.setOriginal(chat, on),
    clear: () => drafts.clearImages(chat),
  };
}

/** "" or "40%": a chat's files are still going up (for its card in the list). */
export function useUploadBadge(hostId: string, agentId: string): string {
  const chat = chatKey(hostId, agentId);
  return useSyncExternalStore(drafts.subscribe, () => drafts.badge(chat));
}

export type FileUploads = ReturnType<typeof useFileUploads>;
