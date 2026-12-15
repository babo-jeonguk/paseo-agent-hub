/** 설정 → 계정: 아이디·비밀번호, 패스키, 로그인한 기기, 다른 기기 모두 로그아웃. */
import { useEffect, useState } from "react";
import { api } from "../../api";
import { addPasskey, passkeyError, passkeysSupported } from "../../passkey";

/** 계정: the 아이디·비밀번호 the login page asks for. Changing them signs out every other device. */
export function AccountPanel() {
  const [info, setInfo] = useState<{ account: boolean; username?: string | null } | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [revokeAsk, setRevokeAsk] = useState(false);
  const [devicesKey, setDevicesKey] = useState(0);
  useEffect(() => {
    api
      .session()
      .then((s) => {
        setInfo(s);
        if (s.username) setUsername(s.username);
      })
      .catch(() => {});
  }, []);
  if (!info) return null;
  const mismatch = again.length > 0 && again !== password;
  const ready = username.trim().length >= 3 && password.length >= 8 && password === again && (!info.account || current.length > 0);
  return (
    <section className="panel account-panel">
      <h3>계정</h3>
      <p className="muted small">
        {info.account
          ? `로그인 아이디: ${info.username ?? ""}. 바꾸면 다른 기기는 모두 로그아웃됩니다.`
          : "아직 아이디·비밀번호가 없어서 접근 토큰으로 들어오고 있습니다. 정하면 다음부터 로그인 화면이 아이디·비밀번호로 바뀝니다."}
      </p>
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setMsg(null);
          api
            .setAccount(username.trim(), password, info.account ? current : undefined)
            .then((r) => {
              setInfo({ account: true, username: r.username });
              setPassword("");
              setAgain("");
              setCurrent("");
              setMsg({ ok: true, text: "저장했습니다. 다음 로그인부터 이 아이디·비밀번호를 씁니다." });
            })
            .catch((e) => setMsg({ ok: false, text: (e as Error).message }))
            .finally(() => setBusy(false));
        }}
      >
        <label>
          아이디
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        {info.account ? (
          <label>
            지금 비밀번호
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </label>
        ) : null}
        <label>
          새 비밀번호 <span className="muted small">(8자 이상)</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <label>
          새 비밀번호 확인
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </label>
        {mismatch ? <p className="error small">두 비밀번호가 다릅니다.</p> : null}
        {msg ? <p className={msg.ok ? "ok-text small" : "error small"}>{msg.text}</p> : null}
        <div>
          <button className="button primary" disabled={!ready || busy}>
            {busy ? "저장 중…" : info.account ? "바꾸기" : "정하기"}
          </button>
        </div>
      </form>
      <PasskeyRows />
      <DeviceRows key={devicesKey} />
      <div className="account-row">
        <span className="muted small">폰을 잃어버렸거나 남의 기기에서 로그인했을 때</span>
        {revokeAsk ? (
          <>
            <button
              type="button"
              className="button small danger"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                api
                  .revokeSessions()
                  .then(() => setMsg({ ok: true, text: "다른 기기는 모두 로그아웃됐습니다. 이 기기는 그대로입니다." }))
                  .catch((e) => setMsg({ ok: false, text: (e as Error).message }))
                  .finally(() => (setBusy(false), setRevokeAsk(false), setDevicesKey((k) => k + 1)));
              }}
            >
              로그아웃시키기
            </button>
            <button type="button" className="button small" onClick={() => setRevokeAsk(false)}>
              취소
            </button>
          </>
        ) : (
          <button type="button" className="button small" onClick={() => setRevokeAsk(true)}>
            다른 기기 모두 로그아웃
          </button>
        )}
      </div>
    </section>
  );
}

/** 패스키: the ones the hub knows, add one on this device (Face ID), remove one. */
function PasskeyRows() {
  const [list, setList] = useState<Array<{ id: string; name: string; createdAt: string; lastUsedAt: string | null }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => void api.passkeys().then((r) => setList(r.passkeys)).catch(() => setList([]));
  useEffect(load, []);
  const device = /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Mac/.test(navigator.userAgent) ? "Mac" : /Android/.test(navigator.userAgent) ? "Android" : "이 기기";
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" }) : "아직");
  return (
    <div className="passkeys">
      <div className="account-row">
        <strong className="small">패스키</strong>
        <span className="muted small">아이디·비밀번호 없이 Face ID·Touch ID로 들어갑니다</span>
        {passkeysSupported() ? (
          <button
            type="button"
            className="button small primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setMsg(null);
              addPasskey(`${device} ${new Date().toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}`)
                .then(() => (setMsg({ ok: true, text: "추가했습니다. 다음 로그인부터 '패스키로 들어가기'를 누르면 됩니다." }), load()))
                .catch((e) => setMsg({ ok: false, text: passkeyError(e) }))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "기다리는 중…" : "이 기기에 패스키 추가"}
          </button>
        ) : (
          <span className="muted small">이 브라우저는 패스키를 지원하지 않습니다</span>
        )}
      </div>
      {list?.length ? (
        <ul className="passkey-list">
          {list.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <span className="muted small">
                추가 {day(p.createdAt)} · 마지막 사용 {day(p.lastUsedAt)}
              </span>
              <button type="button" className="button small" onClick={() => void api.removePasskey(p.id).then(load)}>
                지우기
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {msg ? <p className={msg.ok ? "ok-text small" : "error small"}>{msg.text}</p> : null}
    </div>
  );
}

/** 로그인한 기기: which browsers are signed in, when each was last here; sign one out. */
function DeviceRows() {
  const [list, setList] = useState<Awaited<ReturnType<typeof api.devices>>["devices"] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => void api.devices().then((r) => setList(r.devices)).catch((e) => setErr((e as Error).message));
  useEffect(load, []);
  const when = (iso: string) => {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (min < 2) return "지금";
    if (min < 60) return `${min}분 전`;
    if (min < 48 * 60) return `${Math.round(min / 60)}시간 전`;
    return new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
  };
  return (
    <div className="devices">
      <div className="account-row">
        <strong className="small">로그인한 기기</strong>
      </div>
      {list?.length ? (
        <ul className="passkey-list device-list">
          {list.map((d) => (
            <li key={d.id}>
              <span>
                {d.device || "알 수 없음"}
                {d.current ? <span className="device-current small"> · 이 기기</span> : null}
              </span>
              <span className="muted small">
                {when(d.lastSeenAt)} · {d.ip}
              </span>
              {d.current ? null : (
                <button type="button" className="button small" onClick={() => void api.revokeDevice(d.id).then(load).catch((e) => setErr((e as Error).message))}>
                  로그아웃
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : list ? (
        <p className="muted small">아직 기록이 없습니다.</p>
      ) : null}
      {err ? <p className="error small">{err}</p> : null}
    </div>
  );
}
