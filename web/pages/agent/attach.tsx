/**
 * Attaching files to a chat message: the upload state of each file (one at a time, with progress),
 * the chips that show it, and dropping files anywhere on the chat. The pictures take their own path
 * in composer.tsx; everything else is uploaded to the agent's host and sent along by id.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { uploadFile, type UploadedInfo } from "../../api";
import { MAX_FILES, MAX_FILE_BYTES, dragHasFiles, droppedFiles, fileIcon, sizeText, type Dropped } from "../../attach";

export type Attached = {
  key: string;
  file: File;
  /** waiting for the one before it, going to the hub / the host, ready to send, or failed */
  state: "waiting" | "uploading" | "done" | "error";
  sent: number;
  info?: UploadedInfo;
  error?: string;
};

export type FileUploads = ReturnType<typeof useFileUploads>;

let nextKey = 1;

export function useFileUploads(hostId: string, agentId: string) {
  const [items, setItems] = useState<Attached[]>([]);
  // The list as it is right now: two drops in a row both see the first one's files.
  const current = useRef<Attached[]>([]);
  const commit = (change: (list: Attached[]) => Attached[]) => {
    current.current = change(current.current);
    setItems(current.current);
  };
  // What is still wanted (a file taken out while it waits is skipped) and the call in flight.
  const wanted = useRef(new Set<string>());
  const flying = useRef(new Map<string, () => void>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const patch = (key: string, p: Partial<Attached>) => commit((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const run = (a: Attached) => {
    queue.current = queue.current.then(async () => {
      if (!wanted.current.has(a.key)) return;
      patch(a.key, { state: "uploading", sent: 0, error: undefined });
      const up = uploadFile(hostId, agentId, a.file, (sent) => patch(a.key, { sent }));
      flying.current.set(a.key, up.abort);
      try {
        const info = await up.done;
        if (wanted.current.has(a.key)) patch(a.key, { state: "done", info, sent: a.file.size });
      } catch (e) {
        if (!(e as { aborted?: boolean }).aborted) patch(a.key, { state: "error", error: (e as Error).message });
      } finally {
        flying.current.delete(a.key);
      }
    });
  };

  /** Starts uploading these files; returns what could not be taken (too big, over the limit). */
  const add = (files: File[]): { tooBig: string[]; extra: number } => {
    const skipped = { tooBig: [] as string[], extra: 0 };
    let room = MAX_FILES - current.current.length;
    const fresh: Attached[] = [];
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) skipped.tooBig.push(file.name);
      else if (room <= 0) skipped.extra++;
      else {
        room--;
        fresh.push({ key: `f${nextKey++}`, file, state: "waiting", sent: 0 });
      }
    }
    for (const a of fresh) wanted.current.add(a.key);
    commit((list) => [...list, ...fresh]);
    for (const a of fresh) run(a);
    return skipped;
  };

  const remove = (key: string) => {
    wanted.current.delete(key);
    flying.current.get(key)?.();
    commit((list) => list.filter((i) => i.key !== key));
  };
  const retry = (a: Attached) => {
    wanted.current.add(a.key);
    patch(a.key, { state: "waiting", sent: 0, error: undefined });
    run(a);
  };
  /** Forgets everything (after sending, or when the chat changes); uploads in flight are cancelled. */
  const clear = (cancel = true) => {
    if (cancel) for (const abort of flying.current.values()) abort();
    wanted.current.clear();
    commit(() => []);
  };

  // Another agent: its host never saw these files.
  useEffect(() => () => clear(), [hostId, agentId]);

  return {
    items,
    add,
    remove,
    retry,
    clear,
    /** some file has not arrived yet */
    busy: items.some((i) => i.state === "waiting" || i.state === "uploading"),
    failed: items.some((i) => i.state === "error"),
    ids: items.flatMap((i) => (i.state === "done" && i.info ? [i.info.id] : [])),
  };
}

function status(a: Attached): string {
  if (a.state === "done") return sizeText(a.file.size);
  if (a.state === "waiting") return "대기";
  if (a.state === "error") return "실패";
  // Everything is at the hub: it is now passing the file on to the host.
  return a.sent >= a.file.size ? "전달 중…" : `${Math.floor((a.sent / Math.max(1, a.file.size)) * 100)}%`;
}

/** The files of a message being written: name, progress, a way to take one out or try again. */
export function FileChips({ uploads }: { uploads: FileUploads }) {
  return (
    <>
      {uploads.items.map((a) => (
        <span key={a.key} className={`composer-file ${a.state}`} style={{ "--p": `${Math.floor((a.sent / Math.max(1, a.file.size)) * 100)}%` } as React.CSSProperties} title={a.error ?? a.file.name}>
          <span className="composer-file-icon" aria-hidden="true">
            {fileIcon(a.file.name)}
          </span>
          <span className="composer-file-name">{a.file.name}</span>
          <span className={`composer-file-status small ${a.state === "error" ? "error" : "muted"}`}>{status(a)}</span>
          {a.state === "error" ? (
            <button type="button" className="composer-file-retry" onClick={() => uploads.retry(a)}>
              다시
            </button>
          ) : null}
          <button type="button" className="composer-file-x" aria-label={`${a.file.name} 빼기`} onClick={() => uploads.remove(a.key)}>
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
