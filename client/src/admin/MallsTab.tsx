import { ViewTab } from "./SectionsView";
import { useEffect, useState } from "preact/hooks";
import { LEVELS, SPEED_PRESETS, ZONES } from "@coidle/shared";
import { adminApi, type AdminMall, type Overview } from "./adminApi";
import { Badge, Card, confirmBox, Drawer, Empty, Field, fmtDateFull, fmtMoney, Ico, promptBox, Section, Seg, Switch } from "./kit";
import { errMsg, openMall, spectateMall, toast } from "../store";
import { fullTimeText, lagDetail } from "../serverTime";

const FLAGS: { id: string; name: string }[] = [{ id: "feature:lease", name: "租賃功能" }, { id: "feature:open_plan", name: "大店（併格）" }, { id: "feature:instant_build", name: "建造・翻新立刻完工（測試用）" },...ZONES.map((z) => ({ id: `zone:${z.id}`, name: z.name }))];
type Filter = "all" | "real" | "virtual" | "online" | "sandbox";

interface WorldNpc {
  id: string;
  converted?: boolean;
  entry: { name: string; level: number; shops: number };
}

function MallDrawer(props: { m: AdminMall; ov: Overview; mine: boolean; reload: () => Promise<void>; onClose: () => void }) {
  const { m } = props;
  const [funds, setFunds] = useState(String(m.funds));
  const [notice, setNotice] = useState("");
  const [addId, setAddId] = useState("");

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, "ok");
      await props.reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const post = (path: string, body?: unknown) => adminApi.post(`/malls/${m.id}${path}`, body);
  const nonMembers = props.ov.users.filter((u) => u.role === "player" && !m.members_list.some((x) => x.userId === u.id));

  return (
    <Drawer
      onClose={props.onClose}
      title={
        <>
          {m.name} {m.hq ? <Badge tone="cyan">集團本部</Badge> : m.sandbox ? <Badge tone="amber">測試・獨立於世界</Badge> : null}
        </>
      }
      sub={`#${m.id}・建立於 ${fmtDateFull(m.created_at)}`}
    >
      <p class="ad-sub">
        商場時間 {fullTimeText(m.tick)}
        {m.lag === null ? "・測試商場，不受伺服器時間限制" : `・伺服器時間 ${fullTimeText(props.ov.serverTick)}・${m.lag > 0 ? `落後 ${lagDetail(m.lag)}${m.paused ? "（暫停中）" : ""}` : "已追上"}`}
      </p>
      <div class="ad-row">
        <button class="ad-btn pri" onClick={() => void spectateMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
          <Ico n="eye" />
          旁觀（唯讀）
        </button>
        {props.mine && (
          <button class="ad-btn" onClick={() => void openMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
            <Ico n="enter" />
            進入（以創辦人身分操作）
          </button>
        )}
      </div>

      <Section title="基本">
        <div class="ad-form">
          <Field label="等級">
            <select aria-label="等級" value={String(m.level)} onChange={(e) => void act(() => post("/level", { level: Number((e.target as HTMLSelectElement).value) }), "已調整等級")}>
              {LEVELS.map((l) => (
                <option key={l.level} value={l.level}>
                  Lv.{l.level}
                </option>
              ))}
            </select>
          </Field>
          <Field label="追趕速度">
            <select
              aria-label="追趕速度"
              onChange={(e) => {
                const v = (e.target as HTMLSelectElement).value;
                if (v) void act(() => post("/clock", { speed: v }), "已調整追趕速度");
              }}
            >
              <option value="">選擇…</option>
              {SPEED_PRESETS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}（{s.mult}×）
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div class="ad-row">
          <button class="ad-btn sm" onClick={() => void act(() => post("/clock", { paused: true }), "已暫停")}>
            暫停時間
          </button>
          <button class="ad-btn sm" onClick={() => void act(() => post("/clock", { paused: false }), "已繼續")}>
            繼續時間
          </button>
          <button
            class="ad-btn sm"
            onClick={async () => {
              const name = await promptBox("新的商場名稱", m.name);
              if (name) void act(() => post("/rename", { name }), "已改名");
            }}
          >
            改名
          </button>
        </div>
        <div class="ad-row" style={{ alignItems: "flex-end" }}>
          <Field label="資金（¥）" hint={`目前 ${fmtMoney(m.funds)}`}>
            <input type="number" value={funds} onInput={(e) => setFunds((e.target as HTMLInputElement).value)} aria-label="資金" />
          </Field>
          <button class="ad-btn" onClick={() => void act(() => post("/funds", { funds: Number(funds) }), "已設定資金")}>
            設定資金
          </button>
        </div>
      </Section>

      {m.sandbox && !m.hq ? (
        <Section title="事業實驗室（測試商場專用）">
          <p class="ad-sub">一鍵開設集團與四個事業（物流、廣告、飯店溫泉、電力）、撥款、買好起步資產，並把時間往回撥再模擬到現在，讓事業頁一打開就有報表與歷史。會改動這座測試商場的資金與等級。</p>
          <div class="ad-row">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                class="ad-btn"
                onClick={async () => {
                  if (await confirmBox("要布置事業實驗室嗎？", `會開集團與四個事業並模擬 ${d} 天。`)) void act(() => post("/venture-lab", { days: d }), `已布置事業並模擬 ${d} 天`);
                }}
              >
                布置並模擬 {d} 天
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      <Section title="對這座商場發通知">
        <div class="ad-row" style={{ flexWrap: "nowrap" }}>
          <input type="text" style={{ flex: 1, width: "100%" }} maxLength={120} placeholder="通知內容（4–120 字）" value={notice} onInput={(e) => setNotice((e.target as HTMLInputElement).value)} />
          <button
            class="ad-btn"
            disabled={notice.trim().length < 4}
            onClick={() =>
              void act(async () => {
                await post("/notice", { text: notice.trim() });
                setNotice("");
              }, "已送出通知")
            }
          >
            送出
          </button>
        </div>
      </Section>

      <Section title={`成員（${m.members_list.length}）`}>
        <div class="ad-list">
          {m.members_list.map((x) => (
            <div class="ad-row" key={x.userId} style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--ad-line)" }}>
              <span>
                <b>{x.displayName}</b> {x.isFounder && <Badge tone="amber">創辦人</Badge>} {x.isOwner && !x.isFounder && <Badge tone="amber">代表</Badge>}
              </span>
              <span class="ad-row">
                {!x.isOwner && (
                  <button
                    class="ad-link"
                    onClick={async () => {
                      if (await confirmBox(`把「${x.displayName}」設為代表？`, "沒有實際控制人時由代表管事；創辦人紀錄不變。")) void act(() => post("/owner", { userId: x.userId }), "已更換代表");
                    }}
                  >
                    設為代表
                  </button>
                )}
                <button
                  class="ad-link danger"
                  onClick={async () => {
                    if (await confirmBox(`把「${x.displayName}」移出商場？`, "", { danger: true, ok: "移出" })) void act(() => post(`/members/${x.userId}/remove`), "已移出");
                  }}
                >
                  移出
                </button>
              </span>
            </div>
          ))}
        </div>
        <div class="ad-row" style={{ flexWrap: "nowrap" }}>
          <select aria-label="加入成員" value={addId} onChange={(e) => setAddId((e.target as HTMLSelectElement).value)} style={{ flex: 1 }}>
            <option value="">加入成員…</option>
            {nonMembers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.display_name}（{u.username}）
              </option>
            ))}
          </select>
          <button
            class="ad-btn"
            disabled={!addId}
            onClick={() =>
              void act(async () => {
                await post("/members", { userId: Number(addId) });
                setAddId("");
              }, "已加入")
            }
          >
            加入
          </button>
        </div>
      </Section>

      <Section title="功能與區域">
        <p class="ad-sub">開啟＝強制開放、關閉＝強制關閉；沒設定過的依商場等級自動決定。</p>
        <div class="ad-flags">
          {FLAGS.map((f) => {
            const v = m.flags[f.id];
            return (
              <div class="ad-flag" key={f.id}>
                <span>
                  {f.name}
                  <small>{v === undefined ? "依等級" : v ? "強制開" : "強制關"}</small>
                </span>
                <Switch checked={v === true} onChange={(c) => void act(() => adminApi.post(`/malls/${m.id}/flags`, { flag: f.id, value: c }), `已更新 ${f.name}`)} />
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="危險區" danger>
        <div class="ad-row">
          <button
            class="ad-btn danger"
            onClick={async () => {
              if (await confirmBox(`解散「${m.name}」？`, "所有資料會刪除，無法復原。", { danger: true, ok: "解散" })) {
                void act(() => adminApi.post(`/malls/${m.id}/delete`), "已解散");
                props.onClose();
              }
            }}
          >
            解散商場
          </button>
        </div>
      </Section>
    </Drawer>
  );
}

/** 商場：列表、旁觀、進入；點「管理」開側欄調整時鐘、資金、等級、通知、成員、功能旗標、解散 */
export function MallsTab(props: { ov: Overview; mineIds: number[]; reload: () => Promise<void>; detailId?: number | null; setDetail?: (id: number | null) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const virtualIds = new Set(props.ov.users.filter((u) => u.role === "virtual").map((u) => u.id));
  const isVirtual = (m: AdminMall) => m.members_list.some((x) => x.isOwner && virtualIds.has(x.userId));
  const isReal = (m: AdminMall) => !isVirtual(m) && !(m.sandbox && !m.hq);
  const malls = props.ov.malls.filter((m) => (filter === "online" ? m.online > 0 : filter === "sandbox" ? !!m.sandbox && !m.hq : filter === "virtual" ? isVirtual(m) : filter === "real" ? isReal(m) : true));
  const [npcs, setNpcs] = useState<WorldNpc[]>([]);
  // 虛擬玩家裡，原本是世界 NPC 商場轉過來的那幾位
  const [legacy, setLegacy] = useState<Set<number>>(new Set());
  // 一位虛擬玩家可能有好幾座商場，只有最早那座是由 NPC 商場轉來的
  const fromNpc = (m: AdminMall) => m.members_list.some((x) => x.isOwner && legacy.has(x.userId) && m.id === Math.min(...props.ov.malls.filter((o) => o.members_list.some((y) => y.isOwner && y.userId === x.userId)).map((o) => o.id)));
  useEffect(() => {
    void adminApi.get<{ players: { userId: number; legacyNpc: string | null }[] }>("/virtual").then((r) => setLegacy(new Set((r.players ?? []).filter((p) => p.legacyNpc).map((p) => p.userId))), () => {});
    void adminApi.get<{ npcs: WorldNpc[] }>("/npc").then((r) => setNpcs((r.npcs ?? []).filter((n) => !n.converted)), () => {});
  }, []);
  const sel = props.ov.malls.find((m) => m.id === openId) ?? null;
  const [ownDetail, setOwnDetail] = useState<number | null>(null);
  const detailId = props.setDetail ? (props.detailId ?? null) : ownDetail;
  const setDetail = props.setDetail ?? setOwnDetail;
  if (detailId !== null) {
    const m = props.ov.malls.find((x) => x.id === detailId);
    return (
      <>
        <div class="ad-row">
          <button class="ad-btn sm" onClick={() => setDetail(null)}>
            <Ico n="back" />
            回商場列表
          </button>
          <h2>{m?.name ?? `#${detailId}`}</h2>
          <span class="ad-spacer" />
          {m && (
            <>
              <button class="ad-btn pri sm" onClick={() => void spectateMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
                <Ico n="eye" />
                旁觀
              </button>
              <button class="ad-btn sm" onClick={() => setOpenId(m.id)}>
                <Ico n="tune" />
                管理
              </button>
            </>
          )}
        </div>
        <ViewTab path={`/view/malls/${detailId}`} />
        {sel && <MallDrawer key={sel.id} m={sel} ov={props.ov} mine={props.mineIds.includes(sel.id)} reload={props.reload} onClose={() => setOpenId(null)} />}
      </>
    );
  }

  return (
    <>
      <div class="ad-row">
        <Seg
          value={filter}
          options={[
            ["all", `全部 ${props.ov.malls.length}`],
            ["real", `真人 ${props.ov.malls.filter(isReal).length}`],
            ["virtual", `NPC 玩家 ${props.ov.malls.filter(isVirtual).length}`],
            ["online", `有人在場 ${props.ov.malls.filter((m) => m.online > 0).length}`],
            ["sandbox", `測試商場 ${props.ov.malls.filter((m) => m.sandbox && !m.hq).length}`],
          ]}
          onChange={setFilter}
        />
      </div>
      <Card>
        {malls.length === 0 ? (
          <Empty>沒有符合的商場。</Empty>
        ) : (
          <div class="ad-scroll">
            <table class="ad-table num cards">
              <thead>
                <tr>
                  <th>商場</th>
                  <th>成員</th>
                  <th class="r">等級</th>
                  <th class="r">資金</th>
                  <th class="r">遊戲日</th>
                  <th class="r">落後伺服器</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {malls.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div class="ad-cell-main">
                        <b>
                          {m.name}{" "}
                          {isVirtual(m) && (fromNpc(m) ? <Badge tone="cyan">原 NPC 商場</Badge> : <Badge tone="pink">NPC 玩家</Badge>)} {m.hq ? <Badge tone="cyan">集團本部</Badge> : m.sandbox ? <Badge tone="amber">測試・獨立於世界</Badge> : null} {m.online > 0 && <Badge tone="green">{m.online} 人在場</Badge>}
                        </b>
                        <small>#{m.id}</small>
                      </div>
                    </td>
                    <td data-l="成員">
                      <div class="ad-cell-main">
                        <span>{m.members_list.map((x) => `${x.displayName}${x.isOwner ? "★" : ""}`).join("、") || "—"}</span>
                        <small>{m.members} 人</small>
                      </div>
                    </td>
                    <td class="r" data-l="等級">Lv.{m.level}</td>
                    <td class="r" data-l="資金">{fmtMoney(m.funds)}</td>
                    <td class="r" data-l="遊戲日">第 {m.day} 天</td>
                    <td class="r" data-l="落後伺服器">
                      {m.lag === null ? (
                        <span class="dim">獨立</span>
                      ) : m.lag > 0 ? (
                        <Badge tone={m.lag > 5 * 288 ? "red" : "amber"}>
                          {lagDetail(m.lag)}
                          {m.paused ? "・暫停" : ""}
                        </Badge>
                      ) : (
                        <span class="dim">已追上</span>
                      )}
                    </td>
                    <td class="act">
                      <button class="ad-btn pri sm" onClick={() => void spectateMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
                        <Ico n="eye" />
                        旁觀
                      </button>
                      {props.mineIds.includes(m.id) && (
                        <button class="ad-btn sm" onClick={() => void openMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
                          <Ico n="enter" />
                          進入
                        </button>
                      )}
                      <button class="ad-btn sm" onClick={() => setDetail(m.id)}>
                        <Ico n="search" />
                        詳情
                      </button>
                      <button class="ad-btn sm" onClick={() => setOpenId(m.id)}>
                        <Ico n="tune" />
                        管理
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {npcs.length > 0 && (filter === "all" || filter === "virtual") && (
        <Card title={`NPC 商場（${npcs.length}）`} desc="系統的世界商場，不是任何人的帳號；要調整或指揮它們到「NPC 商場」分頁。">
          <div class="ad-row" style={{ flexWrap: "wrap", gap: "6px" }}>
            {npcs.map((n) => (
              <span key={n.id}>
                <Badge tone="cyan">NPC 商場</Badge> {n.entry.name} <small class="dim">Lv.{n.entry.level}・{n.entry.shops} 店</small>
              </span>
            ))}
          </div>
        </Card>
      )}
      {sel && <MallDrawer key={sel.id} m={sel} ov={props.ov} mine={props.mineIds.includes(sel.id)} reload={props.reload} onClose={() => setOpenId(null)} />}
    </>
  );
}
