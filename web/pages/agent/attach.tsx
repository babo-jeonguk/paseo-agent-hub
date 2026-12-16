import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { uploadFile } from "../../api";
import { dragHasFiles, droppedFiles, fileIcon, sizeText, type Dropped } from "../../attach";
import type { Prepared } from "../../images";
import { DraftStore, type Attached } from "./drafts";

export type { Attached };

/** One store for the page: what is attached to each chat outlives the message box that shows it. */
export const drafts = new DraftStore(uploadFile, typeof sessionStorage === "undefined" ? null : sessionStorage);
// Closing or reloading the page would cut an upload off.
if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (e) => {
    if (drafts.anyBusy()) e.preventDefault();
  });

export const chatKey = (hostId: string, agentId: string) => `${hostId}:${agentId}`;

export type FileUploads = ReturnType<typeof useFileUploads>;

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

function status(a: Attached): string {
  if (a.state === "done") return sizeText(a.size);
  if (a.state === "waiting") return "대기";
  if (a.state === "error") return "실패";
  // Everything is at the hub: it is now passing the file on to the host.
  return a.sent >= a.size ? "전달 중…" : `${Math.floor((a.sent / Math.max(1, a.size)) * 100)}%`;
}

/** The files of a message being written: name, progress, a way to take one out or try again. */
export function FileChips({ uploads }: { uploads: FileUploads }) {
  return (
    <>
      {uploads.items.map((a) => (
        <span key={a.key} className={`composer-file ${a.state}`} style={{ "--p": `${Math.floor((a.sent / Math.max(1, a.size)) * 100)}%` } as React.CSSProperties} title={a.error ?? a.name}>
          <span className="composer-file-icon" aria-hidden="true">
            {fileIcon(a.name)}
          </span>
          <span className="composer-file-name">{a.name}</span>
          <span className={`composer-file-status small ${a.state === "error" ? "error" : "muted"}`}>{status(a)}</span>
          {a.state === "error" && a.file ? (
            <button type="button" className="composer-file-retry" onClick={() => uploads.retry(a)}>
              다시
            </button>
          ) : null}
          <button type="button" className="composer-file-x" aria-label={`${a.name} 빼기`} onClick={() => uploads.remove(a.key)}>
            ×
          </button>
        </span>
      ))}
      {uploads.items.find((a) => a.state === "error")?.error ? <span className="error small composer-file-error">{uploads.items.find((a) => a.state === "error")?.error}</span> : null}
    </>
  );
}

/**
 * Files dropped anywhere on `root` (the whole chat, not only the message box). Returns how many
 * files are being dragged over it, or null: that is when the overlay shows.
 */
export function useFileDrop(root: HTMLElement | null, onDrop: (dropped: Dropped) => void): { count: number } | null {
  const [over, setOver] = useState<{ count: number } | null>(null);
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    if (!root) return;
    // dragenter and dragleave fire for every child entered and left; count them to know when the drag really left.
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver({ count: [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === "file").length || 1 });
    };
    const overIt = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(null);
    };
    const drop = (e: DragEvent) => {
      if (!dragHasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setOver(null);
      latest.current(droppedFiles(e.dataTransfer));
    };
    // A drag that ends elsewhere (Esc, or dropped outside the window) never says "leave".
    const reset = () => {
      depth = 0;
      setOver(null);
    };
    root.addEventListener("dragenter", enter);
    root.addEventListener("dragover", overIt);
    root.addEventListener("dragleave", leave);
    root.addEventListener("drop", drop);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      root.removeEventListener("dragenter", enter);
      root.removeEventListener("dragover", overIt);
      root.removeEventListener("dragleave", leave);
      root.removeEventListener("drop", drop);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, [root]);
  return over;
}

/** Covers the chat while files are dragged over it. */
export function DropOverlay({ page, count }: { page: HTMLElement; count: number }) {
  return createPortal(
    <div className="drop-overlay" aria-hidden="true">
      <div className="drop-overlay-box">
        <strong>여기에 놓으면 이 대화에 붙습니다</strong>
        <span>{count > 1 ? `파일 ${count}개` : "파일 1개"} · 사진은 바로 보이고, 다른 파일은 에이전트가 있는 호스트에 저장됩니다</span>
      </div>
    </div>,
    page,
  );
}
