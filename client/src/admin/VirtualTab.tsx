import { useEffect, useState } from "preact/hooks";
import { adminApi, type Overview } from "./adminApi";
import { Badge, Card, Empty, Field, fmtDate, fmtMoney, Switch, confirmBox } from "./kit";
import { errMsg, toast } from "../store";

// 虛擬玩家（docs/virtual-players.md）：玩家看不出來的 AI 經營者。這裡是唯一看得到「虛擬」的地方。

interface Persona {
  policy: "diligent" | "periodic" | "lazy" | "chaotic";
  visitsPerDay: number;
  mistake: number;
  ambition: number;
  maxMalls: number;
  wantsGroup: boolean;
  lifespanDays: number;
}
interface Row {
  userId: number;
  displayName: string;
  state: string;
  source: string;
  legacyNpc: string | null;
  persona: Persona;
  bornAt: number;
  nextAt: number;
  lastSeenAt: number;
  malls: { id: number; name: string; level: number; shops: number; funds: number; station?: string }[];
  groups: string[];
  wallet: number;
}
interface Data {
  settings: { enabled: boolean; maxPlayers: number; joinPerDay: number };
  players: Row[];
  pending: { name: string; days: number; done: number; source: string }[];
  recent: { id: number; ts: number; userId: number; mallId: number; action: string; detail: string }[];
  joined24h: number;
  retention?: { players: number; active: number; churned: number; calibrated: boolean; medianDays: number; leave14d: number; leave60d: number; names?: { n: number; latin: number; kana: number; han: number; avgLen: number } };
}

const POLICY: Record<string, string> = { diligent: "全勤強敵", periodic: "週期型", lazy: "偷懶型", chaotic: "混亂型" };
const STATE: Record<string, string> = { active: "活躍", idle: "凍結", abandoned: "已棄坑", retired: "已淘汰" };
const SOURCE: Record<string, string> = { legacy: "舊 NPC 轉換", starter: "起始", auto: "自動加入", manual: "手動加入" };

export function VirtualTab(props: { ov: Overview; reload: () => Promise<void> }) {
  const [d, setD] = useState<Data | null>(null);
  const [f, setF] = useState({ policy: "", displayName: "", mallName: "", malls: "1" });
  const [openId, setOpenId] = useState<number | null>(null);

  const load = async () => {
    try {
      setD(await adminApi.get<Data>("/virtual"));
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, []);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, "ok");
      await load();
      await props.reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!d) return <p class="ad-empty">載入中…</p>;
  const active = d.players.filter((p) => p.state === "active").length;
  return (
    <>
      {d.retention && (
        <Card title="真人留存追蹤" desc="新虛擬玩家的「棄坑日」依真人實際玩多久來抽；真人 ≥20 位且已離開 ≥8 位才會啟用校正，之前用預設比例。">
          <div class="ad-muted">
            真人 {d.retention.players} 位・7 天內還在玩 {d.retention.active} 位・已離開 {d.retention.churned} 位・離開者中位數玩 {d.retention.medianDays} 天・14 天內離開 {d.retention.leave14d}%・60 天內離開 {d.retention.leave60d}%・
            <b>{d.retention.calibrated ? "已用真人資料校正" : "資料不足，用預設比例"}</b>
            {d.retention.names && d.retention.names.n > 0 && (
              <div>
                真人暱稱風格：{d.retention.names.n} 個・拉丁 {d.retention.names.latin}・日文假名 {d.retention.names.kana}・漢字 {d.retention.names.han}・平均 {d.retention.names.avgLen} 字
                {d.retention.names.n >= 20 ? "（新虛擬玩家的暱稱已依此分布）" : "（滿 20 個才會校正）"}
              </div>
            )}
          </div>
        </Card>
      )}
      <Card title="虛擬玩家設定" desc="玩家看不出這些是 AI 經營的：商場、集團、持股、車站都是真的。人數上限與每日自動加入量改了立刻生效（不用重啟）。">
        <div class="ad-row" style={{ gap: "22px", flexWrap: "wrap" }}>
          <Switch checked={d.settings.enabled} onChange={(v) => void run(() => adminApi.post("/virtual/settings", { enabled: v }), v ? "已開啟" : "已暫停（所有虛擬玩家停止下指令，商場照引擎跑）")} label="啟用（緊急暫停）" />
          <Field label="人數上限" hint={`目前活躍 ${active} 位；最高 100`}>
            <input type="number" min={0} max={100} value={d.settings.maxPlayers} onChange={(e) => void run(() => adminApi.post("/virtual/settings", { maxPlayers: Number((e.target as HTMLInputElement).value) }), "已更新人數上限")} style={{ width: "100px" }} />
          </Field>
          <Field label="每日自動加入上限" hint={`每真實日；0＝關閉自動加入（近 24 小時已加入 ${d.joined24h} 位）`}>
            <input type="number" min={0} max={20} value={d.settings.joinPerDay} onChange={(e) => void run(() => adminApi.post("/virtual/settings", { joinPerDay: Number((e.target as HTMLInputElement).value) }), "已更新每日加入上限")} style={{ width: "100px" }} />
          </Field>
        </div>
        {d.pending.length > 0 && <p class="ad-sub">回填歷史中：{d.pending.map((p) => `${p.name} ${p.done}/${p.days} 日`).join("、")}（做完才會出現在名錄）</p>}
      </Card>

      <Card title="手動加入新玩家" desc="不計入每日自動額度，但受人數上限限制。名字留白會自動從名字庫抽。">
        <div class="ad-row" style={{ gap: "14px", flexWrap: "wrap" }}>
          <Field label="人格">
            <select value={f.policy} onChange={(e) => setF({ ...f, policy: (e.target as HTMLSelectElement).value })}>
              <option value="">隨機</option>
              {Object.entries(POLICY).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="暱稱">
            <input value={f.displayName} onInput={(e) => setF({ ...f, displayName: (e.target as HTMLInputElement).value })} placeholder="自動" />
          </Field>
          <Field label="商場名稱">
            <input value={f.mallName} onInput={(e) => setF({ ...f, mallName: (e.target as HTMLInputElement).value })} placeholder="自動" />
          </Field>
          <Field label="想開幾座商場" hint="最多 6">
            <input type="number" min={1} max={6} value={f.malls} onInput={(e) => setF({ ...f, malls: (e.target as HTMLInputElement).value })} style={{ width: "80px" }} />
          </Field>
          <button class="ad-btn primary" onClick={() => void run(() => adminApi.post("/virtual/add", { policy: f.policy || undefined, displayName: f.displayName || undefined, mallName: f.mallName || undefined, malls: Number(f.malls) }), "已加入新玩家")}>
            加入
          </button>
        </div>
      </Card>

      <Card title={`虛擬玩家（${d.players.length}）`}>
        {d.players.length === 0 ? (
          <Empty>還沒有虛擬玩家（啟動後會先回填歷史，需要幾分鐘到一小時）。</Empty>
        ) : (
          <div class="ad-list">
            {d.players.map((p) => (
              <div class="ad-item" key={p.userId} onClick={() => setOpenId(openId === p.userId ? null : p.userId)} style={{ cursor: "pointer" }}>
                <time>{fmtDate(p.lastSeenAt)}</time>
                <div>
                  <b>{p.displayName}</b> <Badge tone={p.state === "active" ? "green" : "amber"}>{STATE[p.state] ?? p.state}</Badge> <Badge>{POLICY[p.persona.policy]}</Badge> <span class="dim">{SOURCE[p.source] ?? p.source}</span>
                  <div class="ad-sub">
                    {p.malls.map((m) => `${m.name} Lv.${m.level}（${m.shops} 店，${fmtMoney(m.funds)}）`).join("、") || "沒有商場"}
                    {p.groups.length > 0 ? `｜集團：${p.groups.join("、")}` : ""}｜錢包 {fmtMoney(p.wallet)}
                  </div>
                  {openId === p.userId && (
                    <div class="ad-sub">
                      每日上線 {p.persona.visitsPerDay} 次、犯錯率 {Math.round(p.persona.mistake * 100)}%、野心 {p.persona.ambition}、最多 {p.persona.maxMalls} 座、{p.persona.wantsGroup ? "想成立集團" : "不想成立集團"}、{p.persona.lifespanDays > 0 ? `${p.persona.lifespanDays} 天後棄坑` : "長期經營"}｜下次上線 {fmtDate(p.nextAt)}
                      <div class="ad-row" style={{ gap: "8px", marginTop: "6px" }}>
                        <button class="ad-btn" onClick={(e) => (e.stopPropagation(), void run(() => adminApi.post(`/virtual/${p.userId}/visit`), "已上線一次"))}>
                          立刻上線
                        </button>
                        {p.state === "active" ? (
                          <button class="ad-btn" onClick={(e) => (e.stopPropagation(), void run(() => adminApi.post(`/virtual/${p.userId}/state`, { state: "idle" }), "已凍結"))}>
                            凍結
                          </button>
                        ) : (
                          <button class="ad-btn" onClick={(e) => (e.stopPropagation(), void run(() => adminApi.post(`/virtual/${p.userId}/state`, { state: "active" }), "已解除"))}>
                            解除凍結
                          </button>
                        )}
                        <button
                          class="ad-btn danger"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (await confirmBox(`淘汰「${p.displayName}」？`, "不再下任何指令；商場照引擎預設離線處理，之後會自然走到休眠或破產。", { danger: true, ok: "淘汰" })) await run(() => adminApi.post(`/virtual/${p.userId}/state`, { state: "retired" }), "已淘汰");
                          }}
                        >
                          淘汰
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="虛擬玩家動態" desc="上線、開新商場、成立集團、棄坑等紀錄，新的在前。">
        {d.recent.length === 0 ? (
          <Empty>還沒有動態。</Empty>
        ) : (
          <div class="ad-list">
            {d.recent.map((a) => (
              <div class="ad-item" key={a.id}>
                <time>{fmtDate(a.ts)}</time>
                <div>
                  <b>{d.players.find((p) => p.userId === a.userId)?.displayName ?? `#${a.userId}`}</b> <Badge>{a.action}</Badge> <span class="ad-sub">{a.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
