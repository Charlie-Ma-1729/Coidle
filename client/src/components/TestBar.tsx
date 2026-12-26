import { useEffect, useState } from "preact/hooks";

/** 本機測試服的時間快轉列；正式伺服器沒有 /api/test/*，這個元件不會出現 */
const STEPS = [
  { label: "+10 秒", body: { realSeconds: 10 } },
  { label: "+1 分", body: { realSeconds: 60 } },
  { label: "+1 小時", body: { gameHours: 1 } },
  { label: "+1 天", body: { gameHours: 24 } },
  { label: "+7 天", body: { gameHours: 24 * 7 } },
  { label: "+30 天", body: { gameHours: 24 * 30 } },
];

export function TestBar({ loggedIn }: { loggedIn: boolean }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!loggedIn) return;
    // 只在本機網址問，正式站不發多餘的請求
    if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
    fetch("/api/test/status").then(
      (r) => setOn(r.ok && (r.headers.get("content-type") ?? "").includes("json")),
      () => setOn(false),
    );
  }, [loggedIn]);
  if (!on) return null;

  const forward = async (body: object) => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/test/forward", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) setError(((await r.json()) as { error?: string }).error ?? "快轉失敗");
    } catch {
      setError("快轉失敗");
    }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", right: "8px", top: "50%", zIndex: 99999, display: "flex", flexDirection: "column", gap: "4px", padding: "4px", borderRadius: "8px", background: "rgba(20,20,30,.85)", color: "#fff", fontSize: "12px" }}>
      <button type="button" onClick={() => setOpen(!open)}>{busy ? "快轉中…" : "⏩ 測試"}</button>
      {open &&
        STEPS.map((s) => (
          <button type="button" key={s.label} disabled={busy} onClick={() => void forward(s.body)}>
            {s.label}
          </button>
        ))}
      {error && <span>{error}</span>}
    </div>
  );
}
