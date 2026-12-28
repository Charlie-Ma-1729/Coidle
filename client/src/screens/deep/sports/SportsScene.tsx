// 職業運動事業（棒球、足球）：轉播、球員、補強、球場、聯盟。資料來自全服聯賽（/api/malls/:id/sports/:sport）。
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { BB_LEAGUE_NAME, FACILITIES, facilityCost, stadiumCost, PREFS_SPORT, SC_TIER_NAME, SPORT_RULE, STYLES, baseKind, ymdOfDay, yenText, type FacilityId, type Sport, type SportsPlayerView, type SportsView } from "@coidle/shared";
import { Btn, Card } from "../../../components/ui";
import { VTab } from "../../../components/VTabs";
import { request } from "../../../api";
import { errMsg, mallId, run, toast } from "../../../store";
import type { DeepSceneProps } from "../index";
import type { StageData } from "./SportsStage";
import { Broadcast, Stage } from "./Broadcast";
import { StallStreet } from "../keiba/StallStreet";
import type { RoomId } from "./rooms";
import { PARK_SPOTS, teamSpots, type Spot } from "./spots";
import "./sports.css";

const dateText = (day: number): string => {
  const { y, m, d } = ymdOfDay(day);
  return `${y}/${m}/${d}`;
};

type Act = (action: string, args?: Record<string, unknown>, ok?: string) => Promise<void>;

/** 入口地圖：Pixi 場景上每棟建築蓋一個可點的區塊 */
function SpotMap({ data, spots, badges, pick }: { data: StageData; spots: Spot[]; badges: Record<string, string>; pick: (id: string) => void }) {
  return (
    <>
    <div class="sp-map">
      <Stage data={data} />
      {spots.map(({ id, name, icon, rect: [x, y, w, h] }) => (
        <button key={id} type="button" class="sp-spot" aria-label={name} style={{ left: `${x / 8}%`, top: `${y / 5}%`, width: `${w / 8}%`, height: `${h / 5}%` }} onClick={() => pick(id)}>
          <span>
            {icon} {name}
            {badges[id] ? <em>{badges[id]}</em> : null}
          </span>
        </button>
      ))}
    </div>
    {/* 手機畫面小：地圖下面再排一組大按鈕 */}
    <div class="sp-list">
      {spots.map(({ id, name, icon }) => (
        <Btn key={id} kind="ghost" onClick={() => pick(id)}>
          {icon} {name}
          {badges[id] ? `（${badges[id]}）` : ""}
        </Btn>
      ))}
    </div>
    </>
  );
}

const PERK_ICON: Record<string, string> = { rail: "🚃", hotel: "🏨", food: "🍜", ads: "📺", pharma: "💊", tech: "💻" };
const VENTURE_NAME: Record<string, string> = { rail: "鐵路", hotel: "飯店", food: "外食", ads: "廣告", pharma: "藥妝", tech: "科技" };

const HELP: [title: string, lines: (bb: boolean) => string[]][] = [
  ["一年怎麼過", (bb) => (bb ? ["春天熱身賽，接著例行賽、高潮系列賽、日本一決定戰。", "秋天選秀（含育成選秀），休賽期續約、FA、入札。", "7 月底後到球季結束不能挖別隊的人。"] : ["8 月開季、隔年 5 月收官，冬天休兵；還有聯盟盃和天皇盃。", "排名前面升級、墊底降級；看台、青訓和財務不合格拿不到上一級執照。", "1、6、7、8 月可以移籍和租借。"])],
  ["錢從哪來", () => ["比賽日：門票、周邊、包廂、攤商抽成。", "每天：轉播與贊助進帳，扣球員年薪與球場維護。", "季票在開季時一次收款；冠名權按年進帳。"]],
  ["對集團的好處", () => ["球隊越紅，商場客流和鐵路、飯店、外食、廣告、藥妝、科技的營收越高，藝人也跟著漲人氣。", "就算球隊本身小虧，整個集團可能還是賺的。"]],
  ["怎麼變強", () => ["簽自由球員或向別隊出價；聘擅長你方針的監督。", "球隊越紅選手開價越高；別隊每月也在搶人。", "升訓練設施讓年輕人長得快，防護設施讓傷兵少。", "球員不滿會要求交易，太久不上場記得處理。"]],
];

function Help({ sport }: { sport: Sport }) {
  return (
    <>
      {HELP.map(([title, lines]) => (
        <Card key={title} title={title}>
          {lines(sport === "baseball").map((t) => (
            <p key={t} class="small">{t}</p>
          ))}
        </Card>
      ))}
    </>
  );
}

export function SportsScene({ s, v, vkey }: DeepSceneProps) {
  const sport = baseKind(vkey) as Sport;
  const [view, setView] = useState<SportsView | null>(null);
  const [peek, setPeek] = useState(0);
  const [fast, setFast] = useState(false);
  const [give, setGive] = useState(0);
  const [parkAt, setParkAt] = useState<string | null>(null);
  const [teamAt, setTeamAt] = useState<string | null>(null);
  const load = useCallback(() => {
    void request<SportsView>("GET", `/api/malls/${mallId.value}/sports/${sport}${peek ? `?peek=${peek}` : ""}`).then(setView, (e) => toast(errMsg(e), "error"));
  }, [sport, peek]);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);
  const act: Act = async (action, args = {}, ok) => {
    await run({ type: "ventureAct", kind: vkey, action, args }, ok);
    load();
  };
  if (!view) return <p class="small dim">讀取聯賽資料中…</p>;
  const c = view.club;
  if (!c)
    return (
      <Join view={view} act={act} cash={(s.ventures as Record<string, { cash?: number }> | undefined)?.[vkey]?.cash ?? s.funds} />
    );
  const match = view.live?.match ?? view.matches[0] ?? null;
  // 換算成本機時間
  const offset = view.nowMs - Date.now();
  // 只取到秒：每次重抓都有毫秒誤差，場景不必跟著重建
  const local = (ms: number) => Math.round((ms - offset) / 1000) * 1000;
  const live = view.live ? { start: local(view.live.startMs), end: local(view.live.endMs) } : undefined;
  const pct = (n: number) => `+${(n * 100).toFixed(1)}%`;
  const perkChips: [string, string, number][] = [["🏬", "商場客流", c.perks.mall], ...c.perks.ventures.map((x): [string, string, number] => [PERK_ICON[x.kind] ?? "🏢", `${VENTURE_NAME[x.kind] ?? x.kind}營收`, x.bonus])];
  const perkCard = (
    <Card title="📣 球隊帶給集團" right={<span class="small dim">人氣 {c.fame}，越紅加越多</span>}>
      <div class="sp-perks">
        {perkChips.map(([icon, name, bonus]) => (
          <div key={name} class="sp-perk">
            <span>{icon}</span>
            <b>{pct(bonus)}</b>
            <small>{name}</small>
            <i style={{ width: `${Math.min(100, (bonus / 0.09) * 100)}%` }} />
          </div>
        ))}
      </div>
      <p class="small dim">{c.perks.talent ? "旗下藝人靠始球式漲人氣。" : ""}{c.perks.card ? "已併入集團共用點數。" : "開集團共用點數還能再加。"}{c.perks.gain ? `其他事業累計多賺 ${yenText(c.perks.gain)}。` : ""}</p>
    </Card>
  );
  const facs = (ids: FacilityId[]) =>
    ids.map((id) => {
      const f = FACILITIES[id]!;
      const lv = c.fac[id] ?? 0;
      // 和伺服器相同的前置條件：包廂要指定管理或自有球場、屋頂只能蓋在自有球場
      const need = id === "box" && c.stadium === "public" ? "要先拿到指定管理或自有球場" : id === "roof" && c.stadium !== "own" ? "要先蓋自有球場" : null;
      return (
        <div key={id} class="sp-row">
          <span><b>{f.name}</b>　Lv.{lv}／{f.max}<span class="small dim">　{f.hint}{need ? `・🔒 ${need}（在「營運辦公室」辦理）` : ""}</span></span>
          <Btn small kind="primary" disabled={lv >= f.max || !!need} onClick={() => act("upgrade", { facility: id }, `${f.name}升級`)}>{lv >= f.max ? "最高級" : `升級 ${yenText(facilityCost(sport, id, lv + 1))}`}</Btn>
        </div>
      );
    });
  const facCard = (...ids: FacilityId[]) => <Card title="升級">{facs(ids)}</Card>;
  const injured = c.roster.filter((p) => p.hurtDays);
  const young = c.roster.filter((p) => p.dev || p.age <= 22);

  const parkRoom = (id: string) => {
    switch (id) {
      case "stadium":
        return (
          <>
            {facCard("seats", "box", "pitch", "roof")}
            {c.licence && <p class="small">📋 {SC_TIER_NAME[c.tier - 1]}執照：{c.licence}。</p>}
          </>
        );
      case "screen":
        return facCard("screen");
      case "stalls":
        return (
          <>
            <StallStreet s={s} v={v} vkey={vkey} shops={c.shops} open={view.homeToday} dayName="主場比賽日" field="pitch" back={{ label: "回球場", go: () => setParkAt(null) }} send={(action, args, done) => act(action, args, done)} />
            <p class="small dim">招商收租金與抽成，有自家外食品牌可以讓它進駐。主場比賽日依觀眾人數入帳。</p>
          </>
        );
      case "goods":
        return facCard("fanzone");
      case "office":
        return (
          <>
        <Card title="球場" right={<span class="small dim">{c.stadium === "public" ? `每場租金 ${yenText(c.rent)}` : c.stadium === "designated" ? "指定管理中" : "自有球場"}</span>}>
          <div class="row sp-wrap">
            {c.stadium === "public" && <Btn small onClick={() => act("stadium", { to: "designated" }, "取得指定管理權")}>爭取指定管理 {yenText(stadiumCost(sport, "designated"))}</Btn>}
            {c.stadium !== "own" && <Btn small onClick={() => act("stadium", { to: "own" }, "自有球場啟用")}>蓋自有球場 {yenText(stadiumCost(sport, "own"))}</Btn>}
            {c.naming ? <span class="small">冠名：{c.naming.sponsor}球場（剩 {c.naming.until} 季，年 {yenText(c.naming.annual)}）</span> : c.stadium !== "public" && <Btn small onClick={() => act("naming", {}, "冠名簽約")}>賣冠名權（年約 {yenText(c.namingOffer)}）</Btn>}
          </div>
          {c.stadium === "public" && <p class="small dim">拿到指定管理或自有球場後，才能賣冠名權、蓋包廂（屋頂只能蓋在自有球場）。</p>}
        </Card>
          </>
        );
      default:
        return (
          <>
        <Card title={`票價 ×${c.ticket.toFixed(2)}`} right={<span class="small dim">太貴觀眾會跑掉</span>}>
          <div class="row sp-wrap">
            <Btn small kind={c.seasonTicket ? "primary" : "ghost"} onClick={() => act("seasonTicket", { on: !c.seasonTicket })}>季票：{c.seasonTicket ? "開賣" : "不賣"}{c.seats ? `（本季 ${c.seats.toLocaleString()} 席）` : ""}</Btn>
            {[0.7, 0.85, 1, 1.15, 1.3, 1.5].map((x) => (
              <Btn key={x} small kind={Math.abs(c.ticket - x) < 0.01 ? "primary" : "ghost"} onClick={() => act("price", { price: x })}>×{x}</Btn>
            ))}
          </div>
          <p class="small dim">每天固定：轉播與贊助 +{yenText(c.mediaDay)}，年薪 −{yenText(c.wagesDay)}，球場維護 −{yenText(c.upkeepDay)}。門票在比賽日入帳。</p>
        </Card>
          </>
        );
    }
  };

  const teamRoom = (id: string) => {
    switch (id) {
      case "roster":
        return (
          <>
        <Card title={`名單 ${c.roster.length}／${SPORT_RULE.rosterMax[sport]} 人`} right={<span class="small dim">年薪合計約 {yenText(c.wagesDay * 365)}{c.premium > 1.05 ? `・球隊當紅，行情 ×${c.premium.toFixed(1)}` : ""}</span>}>
          <Players list={c.roster} sport={sport}>
            {(p) => (
              <>
                {p.dev ? (
                  <Btn small kind="primary" onClick={() => act("register", { player: p.id }, `${p.name} 支配下登錄`)}>支配下登錄</Btn>
                ) : (
                  <Btn small kind={p.farm ? "primary" : "ghost"} onClick={() => act("farm", { player: p.id })}>{p.farm ? (sport === "baseball" ? "二軍中・升一軍" : "板凳中・排回") : sport === "baseball" ? "下二軍" : "放板凳"}</Btn>
                )}
                {sport === "baseball" && !p.dev && p.ovr < 45 && <Btn small kind="ghost" onClick={() => act("develop", { player: p.id }, `${p.name} 轉為育成`)}>轉育成</Btn>}
                {sport === "baseball" && !p.dev && p.ovr >= 68 && p.age <= 31 && <Btn small kind="ghost" onClick={() => act("post", { player: p.id }, `${p.name} 入札成立`)}>入札</Btn>}
                {sport === "soccer" && !p.loan && p.age <= 23 && <Btn small kind="ghost" onClick={() => act("loanOut", { player: p.id }, `${p.name} 外借`)}>外借</Btn>}
                <Btn small kind="ghost" onClick={() => act("renew", { player: p.id, years: 3 }, `和 ${p.name} 續約 3 季`)}>續約 3 季</Btn>
                <Btn small kind="ghost" onClick={() => act("release", { player: p.id }, `${p.name} 離隊`)}>解約</Btn>
              </>
            )}
          </Players>
        </Card>
            {facCard("training")}
          </>
        );
      case "manager":
        return (
          <>
        <Card title="比賽方針">
          <div class="row sp-wrap">
            {Object.entries(STYLES[sport]).map(([id, name]) => (
              <Btn key={id} small kind={c.style === id ? "primary" : "ghost"} onClick={() => act("style", { style: id }, `方針改成${name}`)}>{name}</Btn>
            ))}
          </div>
        </Card>
        <Card title="監督" right={c.manager ? <span class="small">{c.manager.name}（能力 {c.manager.skill}・{(STYLES[sport] as Record<string, string>)[c.manager.style]}）</span> : <span class="small dim">還沒有監督</span>}>
          <p class="small dim">監督擅長的方針和球隊方針一致時加成更多。薪水按年計。</p>
          <div class="sp-players">
            {view.managers.map((m) => (
              <div key={m.id} class="sp-row">
                <span>{m.name}<span class="small dim">　能力 {m.skill}　擅長 {(STYLES[sport] as Record<string, string>)[m.style]}　年薪 {yenText(m.salary)}</span></span>
                <Btn small kind="ghost" onClick={() => act("manager", { manager: m.id }, `${m.name} 就任`)}>聘請</Btn>
              </div>
            ))}
          </div>
        </Card>
          </>
        );
      case "medical":
        return (
          <>
            <Card title={`傷兵 ${injured.length} 人`}>
              <Players list={injured} sport={sport} draft>{() => null}</Players>
            </Card>
            {facCard("medical")}
          </>
        );
      case "scout":
        return (
          <>
        {view.draft.length > 0 && (
          <Card title="選秀志願（最多 5 位）" right={<span class="small dim">點一下加入或取消</span>}>
            <Players list={view.draft} sport={sport} draft>
              {(p) => <Btn small kind={c.wish.includes(p.id) ? "primary" : "ghost"} onClick={() => act("wish", { player: p.id })}>{c.wish.includes(p.id) ? `第 ${c.wish.indexOf(p.id) + 1} 志願` : "想要"}</Btn>}
            </Players>
          </Card>
        )}
            {view.draft.length === 0 && <p class="small dim">{sport === "baseball" ? "現在不是選秀期。秋天開選秀時在這裡填志願。" : "球探等級越高，新人與自由球員的素質看得越準。"}</p>}
            {facCard("scout")}
          </>
        );
      case "market":
        return (
          <>
        {view.offers.length > 0 && (
          <Card title="別隊的出價">
            {view.offers.map((o) => (
              <div key={o.id} class="sp-row">
                <span>{o.from} 出 {yenText(o.fee)}{o.give ? ` ＋ ${o.give}` : ""} 要 {o.player}</span>
                <span class="row">
                  <Btn small kind="primary" onClick={() => act("answer", { offer: o.id, yes: true }, "成交")}>放人</Btn>
                  <Btn small onClick={() => act("answer", { offer: o.id, yes: false })}>拒絕</Btn>
                </span>
              </div>
            ))}
          </Card>
        )}
        <Card title="自由球員與外援" right={<span class="small dim">簽約金先付，年薪按日</span>}>
          <Players list={view.free} sport={sport}>
            {(p) => <Btn small kind="primary" onClick={() => act("sign", { player: p.id }, `簽下 ${p.name}`)}>簽下 {yenText(p.fee ?? 0)}</Btn>}
          </Players>
        </Card>
        <Card title="向別隊挖人" right={<span class="small dim">{sport === "baseball" ? "7 月底前或休賽期" : "1、6、7、8 月"}</span>}>
          <label class="small">
            球隊
            <select value={peek} onChange={(e) => setPeek(Number((e.target as HTMLSelectElement).value))}>
              <option value={0}>選一支球隊</option>
              {view.clubs.filter((x) => x.id !== c.id).map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.player ? "（玩家）" : ""}</option>
              ))}
            </select>
          </label>
          {view.others && view.others.club === peek && (
            <>
              <label class="small">
                拿自己的人去換（可不選）　
                <select value={give} onChange={(e) => setGive(Number((e.target as HTMLSelectElement).value))}>
                  <option value={0}>只出錢</option>
                  {c.roster.map((p) => <option key={p.id} value={p.id}>{p.pos} {p.name}（{p.ovr}）</option>)}
                </select>
              </label>
              <Players list={view.others.roster.slice(0, 16)} sport={sport}>
                {(p) => (
                  <>
                    <Btn small kind="ghost" onClick={() => act("offer", { club: peek, player: p.id, fee: give ? Math.round((p.fee ?? 0) * 0.3) : p.fee, ...(give ? { give } : {}) }, "出價送出")}>{give ? `交換＋${yenText(Math.round((p.fee ?? 0) * 0.3))}` : `出價 ${yenText(p.fee ?? 0)}`}</Btn>
                    {sport === "soccer" && <Btn small kind="ghost" onClick={() => act("borrow", { club: peek, player: p.id }, `租借 ${p.name}`)}>租借一季</Btn>}
                  </>
                )}
              </Players>
            </>
          )}
        </Card>
          </>
        );
      default:
        return sport === "soccer" ? (
          <>
          <Card title="青訓學院" right={<span class="small dim">每年 6 月出新人</span>}>
            <Players list={c.youth} sport={sport} draft>
              {(p) => <Btn small kind="primary" onClick={() => act("promote", { player: p.id }, `${p.name} 升上一隊`)}>升一隊</Btn>}
            </Players>
          </Card>
            {facCard("academy")}
          </>
        ) : (
          <Card title="宿舍・育成與年輕選手" right={<span class="small dim">育成要支配下登錄才能上場</span>}>
            <Players list={young} sport={sport}>
              {(p) =>
                p.dev ? (
                  <Btn small kind="primary" onClick={() => act("register", { player: p.id }, `${p.name} 支配下登錄`)}>支配下登錄</Btn>
                ) : (
                  <Btn small kind={p.farm ? "primary" : "ghost"} onClick={() => act("farm", { player: p.id })}>{p.farm ? "升一軍" : "下二軍"}</Btn>
                )
              }
            </Players>
          </Card>
        );
    }
  };

  const badges: Record<string, string> = {
    market: view.offers.length ? `出價 ${view.offers.length}` : "",
    scout: view.draft.length ? "選秀中" : "",
    medical: injured.length ? `${injured.length} 人` : "",
    stalls: `${c.shops.length}／10`,
  };
  const teamList = teamSpots(sport);
  /** 內容少的房間上方放室內場景；清單長的就不放 */
  const scene: Record<string, boolean> = { stadium: true, screen: true, goods: true, office: true, finance: true, medical: true, scout: !view.draft.length, youth: sport === "soccer" && c.youth.length <= 8 };
  const inside = (spots: Spot[], id: string, back: string, leave: () => void, body: preact.ComponentChildren) => {
    const spot = spots.find((x) => x.id === id)!;
    return (
      <>
        <div class="row sp-head">
          <Btn small kind="ghost" onClick={leave}>‹ 回{back}</Btn>
          <b>{spot.icon} {spot.name}</b>
        </div>
        {scene[id] && <Stage key={id} data={{ mode: "room", room: id as RoomId, sport, club: c }} />}
        {body}
      </>
    );
  };

  return (
    <>
      <VTab id="park">
        {parkAt ? (
          inside(PARK_SPOTS, parkAt, "球場", () => setParkAt(null), parkRoom(parkAt))
        ) : (
          <>
            <SpotMap data={{ mode: "park", sport, club: c, rain: view.rain }} spots={PARK_SPOTS} badges={badges} pick={setParkAt} />
            <p class="small dim sp-tip">點建築物進去：升級、招攤商、訂票價、簽冠名都在裡面。</p>
            {perkCard}
          </>
        )}
      </VTab>
      <VTab id="team">
        {teamAt ? (
          inside(teamList, teamAt, "球團", () => setTeamAt(null), teamRoom(teamAt))
        ) : (
          <>
            <SpotMap data={{ mode: "office", club: c, draft: view.draft.slice(0, 5).map((p) => `${p.pos} ${p.name}`) }} spots={teamList} badges={badges} pick={setTeamAt} />
            <p class="small dim sp-tip">點建築物進去：名單、監督與方針、傷兵、{sport === "baseball" ? "選秀、補強、育成。場上粉色是一軍、綠色是二軍與育成" : "球探、補強、青訓。場上粉色是先發名單、綠色是板凳"}，灰色是傷兵。</p>
          </>
        )}
      </VTab>
      <VTab id="game">
        <Broadcast data={{ mode: sport === "baseball" ? "bb" : "sc", match, us: c.name, fast: fast && !live, ...(live ? { live } : {}) }} />
        <div class="row sp-wrap">
          {live ? <span class="sp-live">● 直播中</span> : <Btn small kind={fast ? "primary" : "ghost"} onClick={() => setFast(!fast)}>⏩ 快轉看精華</Btn>}
          {match?.rain && <span class="small">🌧️ 雨戰</span>}
          {match?.night && <span class="small">🌙 夜間照明</span>}
        </div>
        <p class="small">
          {view.season} 季・{view.stageText}　｜　{c.name}　{c.w} 勝 {c.l} 敗 {c.d} 和　｜　戰力 {c.strength}　人氣 {c.fame}
        </p>
        {view.matches.length > 1 && (
          <Card title="近期比賽">
            {view.matches.map((m) => (
              <p key={m.id} class="small">{dateText(m.day)}　{m.label}　{m.homeName} {m.out.home}－{m.out.away} {m.awayName}</p>
            ))}
          </Card>
        )}
      </VTab>
      <VTab id="league">
        {view.challenges.map((f) => (
          <Card key={f.club} title={`⚔️ ${f.name} 下戰書`}>
            <div class="row">
              <Btn small kind="primary" onClick={() => act("friendlyAnswer", { club: f.club, yes: true }, "明天開打")}>應戰</Btn>
              <Btn small onClick={() => act("friendlyAnswer", { club: f.club, yes: false })}>婉拒</Btn>
            </div>
          </Card>
        ))}
        {sport === "baseball" && view.series.length > 0 && (
          <Card title="季後賽">{view.series.map((x) => <p key={x} class="small">{x}</p>)}</Card>
        )}
        {(sport === "baseball" ? [0, 1] : [c.tier, ...[1, 2, 3, 4].filter((t) => t !== c.tier)]).map((tier) => (
          <Card key={tier} title={sport === "baseball" ? BB_LEAGUE_NAME[tier]! : SC_TIER_NAME[tier]!}>
            <table class="sp-table">
              <thead>
                <tr><th>#</th><th>球隊</th><th>勝</th><th>敗</th><th>和</th><th>{sport === "baseball" ? "得失分" : "積分"}</th><th></th></tr>
              </thead>
              <tbody>
                {view.clubs.filter((x) => x.tier === tier).map((x, i) => (
                  <tr key={x.id} class={x.id === c.id ? "me" : ""}>
                    <td>{i + 1}</td>
                    <td>{x.name}{x.player ? " 👤" : ""}</td>
                    <td>{x.w}</td>
                    <td>{x.l}</td>
                    <td>{x.d}</td>
                    <td>{sport === "baseball" ? x.diff : x.pts}</td>
                    <td>{x.player && x.id !== c.id && <Btn small kind="ghost" onClick={() => act("friendly", { club: x.id }, "戰書送出")}>下戰書</Btn>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
        <Card title="🗞️ 運動新聞">
          {view.news.length === 0 && <p class="small dim">還沒有消息。</p>}
          {view.news.map((n, i) => (
            <p key={i} class={`small ${n.mine ? "sp-mine" : ""}`}>{dateText(n.day)}　{n.text}</p>
          ))}
        </Card>
        {c.titles.length > 0 && <Card title="🏆 榮譽">{c.titles.map((t) => <p key={t} class="small">{t}</p>)}</Card>}
      </VTab>
      <VTab id="help">
        <Help sport={sport} />
      </VTab>
    </>
  );
}

function Players(props: { list: SportsPlayerView[]; sport: Sport; draft?: boolean; children: (p: SportsPlayerView) => preact.ComponentChildren }) {
  if (!props.list.length) return <p class="small dim">目前沒有人。</p>;
  return (
    <div class="sp-players">
      {props.list.map((p) => (
        <div key={p.id} class="sp-row">
          <span>
            <b class="sp-pos">{p.pos}</b> {p.name}
            {p.foreign ? "（外籍）" : ""}
            {p.dev && <span class="sp-tag">育成</span>}
            {p.loan && <span class="sp-tag">租借</span>}
            {p.fa && <span class="sp-tag">FA</span>}
            {!!p.form && !props.draft && <span class="small">　{p.form > 1 ? "🔺狀態好" : p.form < -1 ? "🔻低潮" : ""}</span>}
            <span class="small dim">　{p.age} 歲　{props.draft ? "" : `實力 ${p.ovr}　年薪 ${yenText(p.salary)}${p.years ? `　約剩 ${p.years} 季` : ""}`}</span>
            <small class="sp-bio dim">{p.note}</small>
            {!!p.hurtDays && <span class="sp-tag">傷 {p.hurtDays} 天</span>}
            {p.unhappy && <span class="sp-tag">心生不滿</span>}
          </span>
          <span class="row">{props.children(p)}</span>
        </div>
      ))}
    </div>
  );
}

function Join({ view, act, cash }: { view: SportsView; act: Act; cash: number }) {
  const bb = view.sport === "baseball";
  const [name, setName] = useState("");
  const [pref, setPref] = useState("東京都");
  const [club, setClub] = useState(0);
  const sale = view.clubs.filter((x) => !x.player);
  const picked = sale.find((x) => x.id === club);
  const price = bb ? picked?.price : SPORT_RULE.scFound;
  return (
    <Card title={bb ? "⚾ 收購一支球團" : "⚽ 成立足球俱樂部"}>
      <div class="stack">
        <p class="small">
          {bb
            ? `兩個聯盟共 12 隊，名額固定，只能接手現有球團。條件：商場 Lv.${SPORT_RULE.level.baseball}、集團另有 ${SPORT_RULE.otherVentures} 個事業、休賽期（11 月～1 月）。`
            : `新俱樂部從全國聯賽出發，排名夠好就升級。條件：商場 Lv.${SPORT_RULE.level.soccer}。`}
        </p>
        {view.joinBlock && <p class="small sp-tag-line">目前還不行：{view.joinBlock}</p>}
        {bb && (
          <div class="sp-players">
            {sale.map((x) => (
              <label key={x.id} class="sp-row">
                <span>
                  <input type="radio" name="club" checked={club === x.id} onChange={() => (setClub(x.id), setPref(x.pref))} /> {x.name}
                  <span class="small dim">　{BB_LEAGUE_NAME[x.tier]}　戰力 {x.strength}　人氣 {x.fame}</span>
                </span>
                <span>{yenText(x.price ?? 0)}</span>
              </label>
            ))}
          </div>
        )}
        <label>
          球隊名稱
          <input value={name} maxLength={16} onInput={(e) => setName((e.target as HTMLInputElement).value)} placeholder={bb ? "例：東京海燕" : "例：蒼風 FC"} />
        </label>
        <label>
          本據地
          <select value={pref} onChange={(e) => setPref((e.target as HTMLSelectElement).value)}>
            {PREFS_SPORT.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <p class="small dim">{price ? `${bb ? "收購價" : "籌備費"} ${yenText(price)}，事業現金 ${yenText(cash)}。` : "先選一支球團。"}球員年薪之後按日支付。</p>
        <Btn kind="primary" disabled={!!view.joinBlock || !name.trim() || !price || cash < price} onClick={() => act("join", { club, name: name.trim(), pref }, bb ? "球團入主完成" : "俱樂部成立了")}>
          {bb ? "收購" : "成立"}
        </Btn>
      </div>
    </Card>
  );
}
