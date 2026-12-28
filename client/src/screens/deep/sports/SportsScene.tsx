// 職業運動事業（棒球、足球）：轉播、球員、補強、球場、聯盟。資料來自全服聯賽（/api/malls/:id/sports/:sport）。
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { BB_LEAGUE_NAME, FACILITIES, facilityCost, stadiumCost, PREFS_SPORT, SC_TIER_NAME, SPORT_RULE, STYLES, baseKind, ymdOfDay, yenText, type FacilityId, type Sport, type SportsPlayerView, type SportsView } from "@coidle/shared";
import { Btn, Card } from "../../../components/ui";
import { VTab } from "../../../components/VTabs";
import { request } from "../../../api";
import { errMsg, mallId, run, toast } from "../../../store";
import type { DeepSceneProps } from "../index";
import { SportsStage, type StageData } from "./SportsStage";
import { StallStreet } from "../keiba/StallStreet";
import "./sports.css";

const dateText = (day: number): string => {
  const { y, m, d } = ymdOfDay(day);
  return `${y}/${m}/${d}`;
};

type Act = (action: string, args?: Record<string, unknown>, ok?: string) => Promise<void>;

function Stage({ data }: { data: StageData }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<SportsStage | null>(null);
  useEffect(() => {
    const s = new SportsStage(host.current!);
    stage.current = s;
    void s.start();
    return () => s.destroy();
  }, []);
  useEffect(() => stage.current?.set(data), [data]);
  return <div class="sp-stage" ref={host} />;
}

export function SportsScene({ s, v, vkey }: DeepSceneProps) {
  const sport = baseKind(vkey) as Sport;
  const [view, setView] = useState<SportsView | null>(null);
  const [peek, setPeek] = useState(0);
  const [fast, setFast] = useState(false);
  const [give, setGive] = useState(0);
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
      <VTab id="game">
        <Join view={view} act={act} cash={(s.ventures as Record<string, { cash?: number }> | undefined)?.[vkey]?.cash ?? s.funds} />
      </VTab>
    );
  const match = view.matches[0] ?? null;
  return (
    <>
      <VTab id="game">
        <Stage data={{ mode: sport === "baseball" ? "bb" : "sc", match, us: c.name, fast }} />
        <div class="row sp-wrap">
          <Btn small kind={fast ? "primary" : "ghost"} onClick={() => setFast(!fast)}>⏩ 快轉看精華</Btn>
          {match?.rain && <span class="small">🌧️ 雨戰</span>}
          {match?.night && <span class="small">🌙 夜間照明</span>}
        </div>
        <p class="small">
          {view.season} 季・{view.stageText}　｜　{c.name}　{c.w} 勝 {c.l} 敗 {c.d} 和　｜　戰力 {c.strength}　人氣 {c.fame}
        </p>
        <Card title="比賽方針">
          <div class="row sp-wrap">
            {Object.entries(STYLES[sport]).map(([id, name]) => (
              <Btn key={id} small kind={c.style === id ? "primary" : "ghost"} onClick={() => act("style", { style: id }, `方針改成${name}`)}>{name}</Btn>
            ))}
          </div>
        </Card>
        {view.matches.length > 1 && (
          <Card title="近期比賽">
            {view.matches.map((m) => (
              <p key={m.id} class="small">{dateText(m.day)}　{m.label}　{m.homeName} {m.out.home}－{m.out.away} {m.awayName}</p>
            ))}
          </Card>
        )}
      </VTab>
      <VTab id="team">
        <Stage data={{ mode: "office", club: c, draft: view.draft.slice(0, 5).map((p) => `${p.pos} ${p.name}`) }} />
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
        {sport === "soccer" && (
          <Card title="青訓學院" right={<span class="small dim">每年 6 月出新人，在球場頁升級學院</span>}>
            <Players list={c.youth} sport={sport} draft>
              {(p) => <Btn small kind="primary" onClick={() => act("promote", { player: p.id }, `${p.name} 升上一隊`)}>升一隊</Btn>}
            </Players>
          </Card>
        )}
        <Card title={`名單 ${c.roster.length}／${SPORT_RULE.rosterMax[sport]} 人`} right={<span class="small dim">年薪合計約 {yenText(c.wagesDay * 365)}</span>}>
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
      </VTab>
      <VTab id="market">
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
        {view.draft.length > 0 && (
          <Card title="選秀志願（最多 5 位）" right={<span class="small dim">點一下加入或取消</span>}>
            <Players list={view.draft} sport={sport} draft>
              {(p) => <Btn small kind={c.wish.includes(p.id) ? "primary" : "ghost"} onClick={() => act("wish", { player: p.id })}>{c.wish.includes(p.id) ? `第 ${c.wish.indexOf(p.id) + 1} 志願` : "想要"}</Btn>}
            </Players>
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
      </VTab>
      <VTab id="park">
        <Stage data={{ mode: "park", sport, club: c, rain: view.rain }} />
        <Card title="球場" right={<span class="small dim">{c.stadium === "public" ? `每場租金 ${yenText(c.rent)}` : c.stadium === "designated" ? "指定管理中" : "自有球場"}</span>}>
          <div class="row sp-wrap">
            {c.stadium === "public" && <Btn small onClick={() => act("stadium", { to: "designated" }, "取得指定管理權")}>爭取指定管理 {yenText(stadiumCost(sport, "designated"))}</Btn>}
            {c.stadium !== "own" && <Btn small onClick={() => act("stadium", { to: "own" }, "自有球場啟用")}>蓋自有球場 {yenText(stadiumCost(sport, "own"))}</Btn>}
            {c.naming ? <span class="small">冠名：{c.naming.sponsor}球場（剩 {c.naming.until} 季，年 {yenText(c.naming.annual)}）</span> : c.stadium !== "public" && <Btn small onClick={() => act("naming", {}, "冠名簽約")}>賣冠名權（年約 {yenText(c.namingOffer)}）</Btn>}
            <Btn small kind={c.seasonTicket ? "primary" : "ghost"} onClick={() => act("seasonTicket", { on: !c.seasonTicket })}>季票：{c.seasonTicket ? "開賣" : "不賣"}{c.seats ? `（本季 ${c.seats.toLocaleString()} 席）` : ""}</Btn>
          </div>
        </Card>
        <Card title="球場與設施">
          {Object.entries(FACILITIES).filter(([id]) => sport === "soccer" || id !== "academy").map(([id, f]) => {
            const lv = c.fac[id] ?? 0;
            return (
              <div key={id} class="sp-row">
                <span><b>{f.name}</b>　Lv.{lv}／{f.max}<span class="small dim">　{f.hint}</span></span>
                <Btn small kind="primary" disabled={lv >= f.max} onClick={() => act("upgrade", { facility: id as FacilityId }, `${f.name}升級`)}>{lv >= f.max ? "最高級" : `升級 ${yenText(facilityCost(sport, id as FacilityId, lv + 1))}`}</Btn>
              </div>
            );
          })}
          {c.licence && <p class="small">📋 {SC_TIER_NAME[c.tier - 1]}執照：{c.licence}。</p>}
        </Card>
        <Card title={`票價 ×${c.ticket.toFixed(2)}`} right={<span class="small dim">太貴觀眾會跑掉</span>}>
          <div class="row sp-wrap">
            {[0.7, 0.85, 1, 1.15, 1.3, 1.5].map((x) => (
              <Btn key={x} small kind={Math.abs(c.ticket - x) < 0.01 ? "primary" : "ghost"} onClick={() => act("price", { price: x })}>×{x}</Btn>
            ))}
          </div>
          <p class="small dim">每天固定：轉播與贊助 +{yenText(c.mediaDay)}，年薪 −{yenText(c.wagesDay)}，球場維護 −{yenText(c.upkeepDay)}。門票在比賽日入帳。</p>
        </Card>
      </VTab>
      <VTab id="food">
        <StallStreet s={s} v={v} vkey={vkey} shops={c.shops} open={view.homeToday} dayName="主場比賽日" field="pitch" send={(action, args, done) => act(action, args, done)} />
        <p class="small dim">照賽馬場的美食層：招商收租金與抽成，有自家外食品牌可以讓它進駐。主場比賽日依觀眾人數入帳。</p>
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
            <span class="small dim">　{p.age} 歲　{props.draft ? p.note : `實力 ${p.ovr}　年薪 ${yenText(p.salary)}${p.years ? `　約剩 ${p.years} 季` : ""}`}{!props.draft && p.age < 24 ? `　${p.note}` : ""}</span>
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
