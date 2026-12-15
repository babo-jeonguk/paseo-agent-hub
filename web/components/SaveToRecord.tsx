import { useRef, useState } from "react";
import { useMenu } from "../a11y";
import { recordsApi } from "../records";
import { href } from "../router";

/** A title for saved text: its first heading or line. */
export function recordTitle(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.replace(/^#+\s*/, "").replace(/[*_`]/g, "").slice(0, 80) || "에이전트 답변";
}

/**
 * 저장 under an agent reply: a small menu (메모로, 위키 문서로) like the other menus, so the buttons
 * next to it never move. After saving, the menu says where it went with a link to open it.
 */
export function SaveToRecord({ text, className = "" }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ kind: "notes" | "wiki"; label: string; to: string } | null>(null);
  const openLink = useRef<HTMLAnchorElement>(null);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useMenu(open, () => setOpen(false), { inside: [wrap], menu: list, trigger: btn });
  const save = (kind: "notes" | "wiki") => {
    setError(null);
    setBusy(true);
    const done = (label: string, to: string) => {
      setSaved({ kind, label, to });
      // Focus goes to 열기, not to the next item (which looked like the one just saved).
      requestAnimationFrame(() => openLink.current?.focus({ preventScroll: true }));
      setFlash(true);
      setTimeout(() => setFlash(false), 1400);
    };
    const saving =
      kind === "notes"
        ? recordsApi.addNote({ body: text }).then((n) => done("메모", href({ page: "notes", id: n.id })))
        : recordsApi.addWiki({ title: recordTitle(text), tag: "에이전트", content: text }).then((d) => done("위키", href({ page: "wiki", slug: d.slug })));
    void saving.catch((e: Error) => setError(e.message)).finally(() => setBusy(false));
  };
  return (
    <span ref={wrap} className={`agent-menu msg-save ${className} ${flash ? "ok" : ""}`}>
      <button
        ref={btn}
        type="button"
        className={`copy-btn ${flash ? "ok" : ""}`}
        title="메모나 위키로 저장"
        aria-label="메모나 위키로 저장"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => (e.stopPropagation(), setOpen(!open))}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 3h12v18l-6-4-6 4z" />
        </svg>
        <span className="copy-label">{flash ? "저장됨" : "저장"}</span>
      </button>
      {open ? (
        <div ref={list} className="agent-menu-list msg-save-list" role="menu" aria-label="저장">
          <div className="agent-menu-label">이 답을 저장</div>
          {/* Above the items: the menu grows upward, so they stay under the finger. */}
          {saved ? (
            <a ref={openLink} role="menuitem" className="msg-save-done" href={saved.to} onClick={() => setOpen(false)}>
              {saved.label}에 저장됨 · 열기
            </a>
          ) : null}
          {(["notes", "wiki"] as const).map((kind) => (
            <button key={kind} type="button" role="menuitem" disabled={busy} onClick={() => save(kind)}>
              <span className="check">{saved?.kind === kind ? "✓" : ""}</span>
              {kind === "notes" ? "메모로" : "위키 문서로"}
            </button>
          ))}
          {error ? <span className="error small msg-save-error">{error}</span> : null}
        </div>
      ) : null}
    </span>
  );
}
