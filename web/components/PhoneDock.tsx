import { useEffect, useRef, useState } from "react";
import { DockList, useDockLists } from "./Dock";
import { FavoritesList, useFavoriteList } from "./Favorites";
import { ScratchPad } from "./ScratchPad";
import { UsageList, useUsageLines } from "./UsageWidget";
import { toneOf } from "../usage";

type Tab = "fav" | "status" | "usage" | "memo";

/**
 * The widgets on a phone. Floating boxes there covered the cards, moved each other around when one
 * opened, and let the cards show through. Instead: one bar fixed at the bottom with what each holds
 * (★ 20 · 확인 3 실행 5 · 사용량 100% · 메모), and a sheet from the bottom, full width, for the one tapped.
 * The sheet has tabs to go between them, and closes on a tap outside, a drag down, or opening an agent.
 */
export function PhoneDock() {
  const favorites = useFavoriteList();
  const lists = useDockLists();
  const usage = useUsageLines();
  const [open, setOpen] = useState<Tab | null>(null);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);

  // The list leaves room at its end for the bar.
  useEffect(() => {
    document.documentElement.dataset.phoneDock = "1";
    return () => void delete document.documentElement.dataset.phoneDock;
  }, []);
  // Opening an agent (or any page) closes the sheet.
  useEffect(() => {
    const close = () => setOpen(null);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const { attention, errors, running } = lists;
  const tabs: Array<{ id: Tab; label: string }> = [
    ...(favorites.length ? [{ id: "fav" as const, label: `즐겨찾기 ${favorites.length}` }] : []),
    { id: "status", label: "확인·실행" },
    ...(usage.lines.length ? [{ id: "usage" as const, label: "사용량" }] : []),
    { id: "memo", label: "메모" },
  ];
  const tab = open && tabs.some((t) => t.id === open) ? open : null;

  const dragProps = {
    onTouchStart: (e: React.TouchEvent) => (start.current = e.touches[0].clientY),
    onTouchMove: (e: React.TouchEvent) => start.current != null && setDrag(Math.max(0, e.touches[0].clientY - start.current)),
    onTouchEnd: () => {
      if (drag > 90) setOpen(null);
      start.current = null;
      setDrag(0);
    },
  };

  return (
    <>
      <nav className="phone-dock" aria-label="위젯">
        {favorites.length ? (
          <button type="button" className={tab === "fav" ? "on" : ""} onClick={() => setOpen(tab === "fav" ? null : "fav")}>
            <span className="pd-fav">★</span> {favorites.length}
          </button>
        ) : null}
        <button type="button" className={tab === "status" ? "on" : ""} onClick={() => setOpen(tab === "status" ? null : "status")} aria-label={`확인 필요 ${attention.length}, 오류 ${errors.length}, 실행 중 ${running.length}`}>
          {attention.length ? (
            <span className="pd-count attention">
              <i className="dot attention" />
              {attention.length}
            </span>
          ) : null}
          {errors.length ? (
            <span className="pd-count error">
              <i className="dot error" />
              {errors.length}
            </span>
          ) : null}
          <span className="pd-count running">
            <i className="dot running" />
            {running.length}
          </span>
        </button>
        {usage.top != null ? (
          <button type="button" className={tab === "usage" ? "on" : ""} onClick={() => setOpen(tab === "usage" ? null : "usage")} aria-label="사용량">
            <span className="muted">사용량</span> <b className={`uwd-top ${toneOf(usage.top)}`}>{Math.round(usage.top)}%</b>
          </button>
        ) : null}
        <button type="button" className={tab === "memo" ? "on" : ""} onClick={() => setOpen(tab === "memo" ? null : "memo")}>
          메모
        </button>
      </nav>
      {tab ? (
        <div className="pd-backdrop" onClick={() => setOpen(null)}>
          <div
            className="pd-sheet"
            role="dialog"
            aria-label={tabs.find((t) => t.id === tab)?.label}
            style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pd-head" {...dragProps}>
              <i className="pd-grab" aria-hidden="true" />
              <div className="pd-tabs" role="tablist">
                {tabs.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={t.id === tab ? "on" : ""} onClick={() => setOpen(t.id)}>
                    {t.label}
                  </button>
                ))}
                <button type="button" className="pd-close" onClick={() => setOpen(null)} aria-label="닫기">
                  ✕
                </button>
              </div>
            </div>
            <div className="pd-body">
              {tab === "fav" ? <FavoritesList list={favorites} /> : null}
              {tab === "status" ? (
                attention.length || errors.length || running.length ? (
                  <DockList lists={lists} />
                ) : (
                  <p className="muted small pd-empty">확인할 것도, 실행 중인 것도 없습니다.</p>
                )
              ) : null}
              {tab === "usage" ? <UsageList lines={usage.lines} cols={usage.cols} /> : null}
              {tab === "memo" ? <ScratchPad sheet /> : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
