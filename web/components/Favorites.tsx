import { useMemo } from "react";
import { useNow, useStored } from "../hooks";
import { useLive } from "../live";
import { isOpen, openAgent, opensInTab, toggleHref } from "../router";
import { BUCKET_LABEL, bucketOf, turnTiming, type Agent } from "../types";
import { ProviderLogo } from "./ProviderLogo";
import { api } from "../api";
import { useReorder } from "../reorder";
import { prefetchTimeline } from "../timelineCache";
import { useFloating } from "../floating";

/** The starred agents that still exist, in the user's order. */
export function useFavoriteList(): Agent[] {
  const { agents, boards } = useLive();
  const byKey = useMemo(() => new Map(agents.map((a) => [`${a.hostId}:${a.id}`, a])), [agents]);
  return (boards.favorites ?? []).map((k) => byKey.get(k)).filter((a): a is Agent => !!a && !a.archivedAt);
}

/** The rows (drag to reorder). */
export function FavoritesList({ list }: { list: Agent[] }) {
  const { boards, hosts } = useLive();
  const now = useNow(30_000);
  const { rowProps } = useReorder(boards.favorites ?? [], (next) => void api.orderFavorites(next), "dock-favorites");
  // Which host each one is on, small, once there is more than one host.
  const hostName = hosts.length > 1 ? new Map(hosts.map((h) => [h.id, h.label])) : null;
  return (
    <div className="dock-list">
      <div className="dock-section">
        {list.map((a) => {
          const ref = { hostId: a.hostId, agentId: a.id };
          const b = bucketOf(a);
          const t = turnTiming(a, now);
          return (
            <a
              key={`${a.hostId}:${a.id}`}
              {...rowProps(`${a.hostId}:${a.id}`)}
              onMouseEnter={() => prefetchTimeline(a.hostId, a.id)}
              className={`dock-row reorder-row ${isOpen(ref) ? "open" : ""}`}
              href={toggleHref(ref)}
              onClick={(e) => opensInTab() && (e.preventDefault(), openAgent(ref))}
              title={`${a.title ?? ""}${hostName ? ` · ${hostName.get(a.hostId) ?? ""}` : ""}`}
            >
              <ProviderLogo provider={a.provider} size={14} />
              <span className="dock-title">{a.title || "(제목 없음)"}</span>
              {hostName ? <span className="dock-host">{hostName.get(a.hostId)}</span> : null}
              {t?.running ? <span className="dock-time">{t.text}</span> : null}
              <i className={`dot ${b}`} title={BUCKET_LABEL[b]} aria-label={BUCKET_LABEL[b]} />
            </a>
          );
        })}
      </div>
    </div>
  );
}

/** Starred agents, between the memo and the dock. Shown once something is starred. Click to open. */
export function Favorites() {
  const [state, setState] = useStored("favorites", { collapsed: matchMedia("(max-width: 899.98px)").matches });
  const float = useFloating("favorites");
  const list = useFavoriteList();
  if (!list.length) return null;
  return (
    <aside
      ref={float.ref}
      className={`dock favorites ${state.collapsed ? "collapsed" : ""} ${float.floating ? "floating" : ""}`}
      style={state.collapsed ? { ...float.style, height: undefined } : float.style}
      aria-label="즐겨찾기"
    >
      <button type="button" className="dock-head" {...float.headProps} onClick={() => setState({ collapsed: !state.collapsed })} aria-expanded={!state.collapsed}>
        <span className="dock-count fav">★ 즐겨찾기 {list.length}</span>
        <span className="dock-caret">{state.collapsed ? "▴" : "▾"}</span>
      </button>
      {state.collapsed ? null : <FavoritesList list={list} />}
      {state.collapsed ? null : float.grip}
    </aside>
  );
}
