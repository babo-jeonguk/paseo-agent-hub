/**
 * A message you sent. Tap it for what can be done with it: copy, send it again, put it back in the
 * message box to change it, and (where the provider can) take the chat back to just before it.
 */
import { useContext, useEffect, useRef, useState } from "react";
import { useMenu } from "../../a11y";
import { api, type AttachedFile } from "../../api";
import { Linkify } from "../../components/Markdown";
import { copyText } from "../../components/Copy";
import { fillComposer } from "../../compose";
import { useLive } from "../../live";
import type { TimelineItem } from "../../types";
import { AgentCtx, attachedFor } from "./context";

type Item = Extract<TimelineItem, { type: "user_message" }>;
type Mode = "conversation" | "files" | "both";

// What the provider can put back is what the agent changed with its editing tools.
const SHELL_NOTE = "에이전트가 편집 도구로 바꾼 파일만 돌아가고, 셸 명령으로 바꾼 파일은 그대로일 수 있습니다.";
const MODES: Array<{ mode: Mode; label: string; detail: string; confirm: string }> = [
  { mode: "conversation", label: "대화만", detail: "이 메시지와 그 뒤의 대화가 사라집니다", confirm: "이 메시지와 그 뒤의 대화가 사라지고, 되돌릴 수 없습니다. 바뀐 파일은 그대로 둡니다." },
  { mode: "files", label: "파일만", detail: "대화는 두고, 그 뒤에 바뀐 파일만 원래대로", confirm: `그 뒤에 에이전트가 바꾼 파일이 이 메시지를 보냈을 때로 돌아가고, 되돌릴 수 없습니다. 대화는 그대로입니다. ${SHELL_NOTE}` },
  { mode: "both", label: "대화와 파일 모두", detail: "이 메시지를 보내기 전 상태로", confirm: `이 메시지와 그 뒤의 대화가 사라지고, 바뀐 파일도 원래대로 돌아가며, 되돌릴 수 없습니다. ${SHELL_NOTE}` },
];

export function UserMessage({ item }: { item: Item }) {
  const ctx = useContext(AgentCtx);
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useMenu(open, () => setOpen(false), { inside: [wrap], menu: list, trigger: bubble });
  const plain = (
    <div className="bubble">
      <Linkify text={item.text} />
    </div>
  );
  // A sub-agent's messages, and nothing to act on: just the text.
  if (!ctx || ctx.readOnly || !item.text) return plain;
  const toggle = (e: React.SyntheticEvent) => {
    // Selecting text to copy, or tapping a link in it, is not asking for the menu.
    if (window.getSelection()?.toString()) return;
    if ((e.target as HTMLElement).closest("a")) return;
    if (!open) {
      const r = bubble.current?.getBoundingClientRect();
      // Open upward when there is no room below (and there is above).
      setUp(Boolean(r && window.innerHeight - r.bottom < 280 && r.top > 280));
    }
    setOpen(!open);
  };
  return (
    <div ref={wrap} className="agent-menu user-bubble-wrap">
      <div
        ref={bubble}
        className="bubble tappable"
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={open}
        title="눌러서 복사, 다시 보내기, 되돌리기"
        onClick={toggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle(e))}
      >
        <Linkify text={item.text} />
      </div>
      {open ? <UserMessageMenu item={item} listRef={list} up={up} close={() => setOpen(false)} /> : null}
    </div>
  );
}

function UserMessageMenu({ item, listRef, up, close }: { item: Item; listRef: React.RefObject<HTMLDivElement | null>; up: boolean; close: () => void }) {
  const ctx = useContext(AgentCtx)!;
  const agent = useLive().agents.find((a) => a.hostId === ctx.hostId && a.id === ctx.agentId);
  const busy = agent?.status === "running" || agent?.status === "initializing";
  const rewind = agent?.rewind;
  const modes = MODES.filter((m) => rewind?.[m.mode]);
  const canRewind = Boolean(item.messageId) && modes.length > 0 && !agent?.archivedAt;
  const [view, setView] = useState<"main" | "rewind" | { confirm: Mode }>("main");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [files, setFiles] = useState<AttachedFile[]>([]);
  useEffect(() => {
    let live = true;
    if (item.messageId) void attachedFor(item.messageId).then((v: { files: AttachedFile[] }) => live && setFiles(v.files));
    return () => {
      live = false;
    };
  }, [item.messageId]);
  const hadAttachments = files.length > 0 || Boolean(item.images?.length) || false;
  const attachNote = hadAttachments ? "사진·파일은 다시 붙여야 합니다" : null;

  const copy = async () => {
    const ok = await copyText(item.text);
    setNote({ ok, text: ok ? "복사했습니다" : "복사하지 못했습니다" });
    if (ok) setTimeout(close, 700);
  };
  const resend = () => {
    setWorking(true);
    api
      .send(ctx.hostId, ctx.agentId, item.text, undefined, undefined, busy ? "queue" : undefined)
      .then(() => {
        setNote({ ok: true, text: busy ? "작업이 끝나면 보냅니다" : "다시 보냈습니다" });
        setTimeout(close, 900);
      })
      .catch((e) => setNote({ ok: false, text: (e as Error).message }))
      .finally(() => setWorking(false));
  };
  const edit = () => {
    fillComposer(ctx.hostId, ctx.agentId, item.text);
    close();
  };
  const doRewind = (mode: Mode) => {
    if (!item.messageId) return;
    setWorking(true);
    api
      .rewind(ctx.hostId, ctx.agentId, item.messageId, mode)
      // The message left the chat: it goes into the box, to be changed and sent again.
      .then(() => {
        if (mode !== "files") fillComposer(ctx.hostId, ctx.agentId, item.text);
        close();
      })
      .catch((e) => {
        setNote({ ok: false, text: (e as Error).message });
        setView("rewind");
      })
      .finally(() => setWorking(false));
  };

  return (
    <div ref={listRef} className={`agent-menu-list user-menu ${up ? "up" : ""}`} role="menu" aria-label="보낸 메시지">
      {view === "main" ? (
        <>
          <button type="button" role="menuitem" onClick={() => void copy()}>
            <span className="menu-text"><strong>복사</strong></span>
          </button>
          <button type="button" role="menuitem" disabled={working} onClick={resend}>
            <span className="menu-text">
              <strong>다시 보내기</strong>
              <span className="muted small">{busy ? "작업이 끝나면 같은 글을 보냅니다" : "같은 글을 지금 보냅니다"}</span>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={edit}>
            <span className="menu-text">
              <strong>입력칸에 넣기</strong>
              <span className="muted small">고쳐서 새 메시지로 보냅니다</span>
            </span>
          </button>
          {attachNote ? <div className="menu-note small muted">{attachNote}</div> : null}
          {canRewind ? (
            <button type="button" role="menuitem" disabled={busy} onClick={() => (setNote(null), setView("rewind"))}>
              <span className="menu-text">
                <strong>이 메시지로 되돌리기 ›</strong>
                <span className="muted small">{busy ? "작업이 끝난 뒤에 할 수 있습니다" : "이 메시지를 보내기 전으로 돌아갑니다"}</span>
              </span>
            </button>
          ) : null}
        </>
      ) : view === "rewind" ? (
        <>
          <div className="agent-menu-label">이 메시지 직전으로 되돌리기</div>
          {modes.map((m) => (
            <button key={m.mode} type="button" role="menuitem" onClick={() => (setNote(null), setView({ confirm: m.mode }))}>
              <span className="menu-text">
                <strong>{m.label}</strong>
                <span className="muted small">{m.detail}</span>
              </span>
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => setView("main")}>
            <span className="menu-text"><strong>‹ 뒤로</strong></span>
          </button>
        </>
      ) : (
        <>
          <div className="agent-menu-label">{MODES.find((m) => m.mode === view.confirm)?.label} 되돌리기</div>
          <p className="menu-confirm small">{MODES.find((m) => m.mode === view.confirm)?.confirm}</p>
          <div className="menu-actions">
            <button type="button" role="menuitem" className="danger" disabled={working} onClick={() => doRewind(view.confirm)}>
              {working ? "되돌리는 중…" : "되돌리기"}
            </button>
            <button type="button" role="menuitem" disabled={working} onClick={() => setView("rewind")}>
              취소
            </button>
          </div>
        </>
      )}
      {note ? <div className={`menu-note small ${note.ok ? "ok-text" : "error"}`}>{note.text}</div> : null}
    </div>
  );
}
