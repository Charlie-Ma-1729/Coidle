// 私鐵（rail）的專屬畫面：沿線動態場景＋工程與營運面板。規則見 shared/src/game/rail.ts；設計見 docs/venture-rail.md。
import { orderedOf } from "@coidle/shared";
import { Coming } from "../../components/Coming";
import { estateRailBuildingsOf, estateRailLiftOf, ESTATE_RAIL, railSummary, SYN, type GState, calendarDay, dayOfTick, dayWeather, railOf, RAIL, THROUGH, THROUGH_IDS, RAIL_LINE_BY_ID, railCanExtend, railNetOf, railPlannedSegs, RAIL_NODE_BY_ID as NODE_BY_ID, timeInfo, assetOf, type RailLineView, CARD_TRANSIT, SPECS, cardEffect, cardOfRail, cardTargetShare, cleanCardName, railCardPartnersFrom } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../api";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { errMsg, mallId, run, toast } from "../../store";
import type { DeepSceneProps } from "./index";
import { RailMap } from "./RailMap";
import { RailStageView } from "./RailStageView";
import { snapshotOf } from "./RailStage.sim";
import { VTab } from "../../components/VTabs";

const ASSET_NAMES: Record<string, string> = { tracks: "區間", stations: "車站", trains: "編成" };
const COSTS: Record<string, number> = { tracks: 6_000_000, stations: 3_000_000, trains: 5_000_000 };
const SERVICE = ["", "疏（每編成 8 趟）", "標準（12 趟）", "密（16 趟）"];

export function RailScene({ s, spec, v, vkey }: DeepSceneProps) {
  const st = railOf(v);
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const syn = railSummary(s.ventures as Record<string, GState | undefined>);
  const adBoards = Object.entries(s.ventures ?? {}).reduce((t, [k, x]) => (k.split("#")[0] === "ads" && x ? t + ((x.deep?.ads as { boards?: Record<string, number> } | undefined)?.boards?.railcar ?? 0) : t), 0);
  const input = { ...snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event), adCars: adBoards, pkgHotels: syn.pkgHotels, estBuildings: estateRailBuildingsOf(s.ventures as Record<string, GState | undefined>) };
  const estLift = estateRailLiftOf(s.ventures as Record<string, GState | undefined>);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const queue = st.queue ?? [];
  const m = v.last?.m ?? {};
  const maxOf = (id: string): number => spec.assets.find((a) => a.id === id)?.max(s.level) ?? 0;
  const have = (id: string): number => assetOf(v, id);
  const planned = (id: string): number => have(id) + queue.filter((q) => q.asset === id).length;
  const lock = (id: string): string | null => {
    if (queue.length >= RAIL.maxQueue) return `同時施工最多 ${RAIL.maxQueue} 件`;
    if (planned(id) >= maxOf(id)) return "已達上限";
    if (id === "trains" && planned("trains") + 1 > planned("tracks") * 2) return "要先蓋區間";
    return null;
  };
  const net = railNetOf(v);
  const mapQueue = queue.map((q) => ({ ...q, progress: Math.max(0, Math.min(1, (today - q.start) / Math.max(1, q.due - q.start))) }));
  const plan = railPlannedSegs(v);
  const buildOnMap = (asset: "tracks" | "stations", args: { node?: string }, ok: string): void => void act("build", { asset, ...args }, ok);
  const id = mallId.value;
  const [lines, setLines] = useState<RailLineView[]>([]);
  const [claiming, setClaiming] = useState(false);
  const reload = (): void => {
    if (id !== null) api.railLines(id).then((r) => setLines(r.lines), () => undefined);
  };
  useEffect(reload, [id, net.line, s.tick > 0 ? Math.floor(s.tick / 288) : 0]);
  const claim = (line: string): void => {
    if (id === null || claiming) return;
    setClaiming(true);
    api.railClaim(id, vkey, line).then(
      (r) => {
        setLines(r.lines);
        toast(`已取得${RAIL_LINE_BY_ID[line]?.name ?? line}的營業許可`, "ok");
        setClaiming(false);
      },
      (e) => {
        toast(errMsg(e), "error");
        setClaiming(false);
      },
    );
  };
  const lineDef = net.line ? RAIL_LINE_BY_ID[net.line] : undefined;
  const serv = st.service ?? 2;
  const contract = st.contract ?? 0;
  const running = assetOf(v, "tracks") > 0 && assetOf(v, "stations") >= 2 && assetOf(v, "trains") > 0;
  const off = calendarDay(today).offDay;
  return (
    <>
      <VTab id="geo">
      <Card title="🗺️ 路線圖" right={<Chip tone={running ? (input.suspended ? "red" : "green") : "dim"}>{running ? (input.suspended ? "颱風停駛" : "營運中") : "尚未通車"}</Chip>}>
        <RailMap input={{ stage: input, net, queue: mapQueue, lines }} eventSeq={today} build={buildOnMap} lock={lock} claim={claim} claiming={claiming} />
      </Card>
      </VTab>
      <VTab id="map">
      <Card title="🚃 沿線實景" right={<Chip tone={running ? (input.suspended ? "red" : "green") : "dim"}>{running ? (input.suspended ? "颱風停駛" : "營運中") : "尚未通車"}</Chip>}>
        <div class="stack">
          <RailStageView input={input} />
          <p class="small dim">
            軌道一段段鋪出去，施工中的區段有吊車與進度條；通車後列車來回跑、月台上有乘客排隊（早晚尖峰人更多）。颱風停駛、下雨有雨絲；站前導流契約會讓車站旁的商場亮起光暈。{off ? "今天是假日，行楽客多。" : "今天是平日，通勤客多。"}
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="ops">
      <Card title="🔁 直通運轉" right={<Chip tone="dim">{`${st.through?.length ?? 0}／${THROUGH_IDS.length}`}</Chip>}>
        <div class="stack">
          {THROUGH_IDS.map((id) => {
            const t = THROUGH[id];
            const on = st.through?.find((x) => x.id === id);
            const day = dayOfTick(s.tick);
            return (
              <Btn key={id} small kind={on ? "primary" : "ghost"} disabled={!!on || assetOf(v, "stations") < t.stations} onClick={() => act("through", { partner: id }, "協定簽訂")}>
                {on ? (day >= on.since ? "✅ " : `⏳ ${on.since - day} 天後開始・`) : ""}
                {t.name}：{t.hint}，乘客 +{Math.round(t.demand * 100)}%（簽約 {money(t.fee)}、每天 {money(t.daily)}
                {on ? "" : `、要 ${t.stations} 座車站`}）
              </Btn>
            );
          })}
        </div>
      </Card>
      <Card title="🏗️ 工程與營運">
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">昨日載客</small>
              <b>{Math.round(m.riders ?? 0).toLocaleString("en-US")} 人</b>
            </div>
            <div>
              <small class="dim">運能利用率</small>
              <b>{Math.round((m.util ?? 0) * 100)}%</b>
            </div>
            <div>
              <small class="dim">通勤／行楽</small>
              <b>
                {Math.round(m.commuters ?? 0)}／{Math.round(m.leisure ?? 0)}
              </b>
            </div>
          </div>
          <p class="small dim">
            同時施工 {queue.length}／{RAIL.maxQueue} 件。數量上限跟著商場等級提高；列車最多是區間（含施工中）的 2 倍：現在區間 {planned("tracks")}，列車最多 {Math.min(maxOf("trains"), planned("tracks") * 2)} 組。
          </p>
          {(["tracks", "stations", "trains"] as const).map((id) => {
            const err = lock(id);
            return (
              <div key={id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span class="small">
                  <b>{ASSET_NAMES[id]}</b>　已通車 {have(id)}／施工中 {queue.filter((q) => q.asset === id).length}／上限 {maxOf(id)}　工期 {RAIL.buildDays[id]} 天
                </span>
                {id === "tracks" ? (
                  (() => {
                    const why = err ?? railCanExtend(net.line, plan);
                    return (
                      <Btn small kind="primary" disabled={!!why} onClick={() => act("build", { asset: "tracks" }, `已發包${lineDef?.name ?? ""}的區間`)}>
                        {why ?? `延伸${lineDef!.name}（${net.segs}／${lineDef!.nodes.length - 1}）${money(COSTS.tracks!)}`}
                      </Btn>
                    );
                  })()
                ) : (
                  <Btn small kind="primary" disabled={!!err} onClick={() => act("build", { asset: id }, `已發包${ASSET_NAMES[id]}`)}>
                    {err ?? `${id === "stations" ? "自動選址設站" : "發包"} ${money(COSTS[id]!)}`}
                  </Btn>
                )}
              </div>
            );
          })}
          <div class="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Btn small kind="ghost" disabled={!!lock("trains")} onClick={() => act("build", { asset: "trains", used: true }, "已買下中古車")}>
              買大手私鐵的中古車 {money(COSTS.trains! * RAIL.usedCar.price)}（{lock("trains") ?? `${RAIL.usedCar.days} 天到、故障與電費多`}）
            </Btn>
            {(st.used ?? 0) > 0 && (
              <Btn small kind="ghost" disabled={!!st.refit} onClick={() => act("refitTrain", {}, "送廠整修")}>
                {st.refit ? "一組整修中" : `整修一組中古車 ${money(COSTS.trains! * RAIL.usedCar.refitPrice)}（${RAIL.usedCar.refitDays} 天、期間少一組）`}
              </Btn>
            )}
            <span class="small dim">
              新車 {assetOf(v, "trains") - (st.used ?? 0)} 組・中古 {st.used ?? 0} 組
            </span>
          </div>
          {queue.length > 0 && (
            <div class="stack">
              <b class="small">施工中</b>
              {queue.map((q) => (
                <div key={q.id} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span class="small">
                    {ASSET_NAMES[q.asset]}
                    {q.asset === "tracks" ? `（${lineDef?.name ?? ""}）` : q.node ? `（${NODE_BY_ID[q.node]?.name ?? q.node}）` : ""}　剩 {Math.max(0, q.due - today)} 天完工
                  </span>
                  <Btn small kind="ghost" onClick={() => act("cancelBuild", { id: q.id }, "已中止，退 50% 工程款")}>
                    中止（退 50%）
                  </Btn>
                </div>
              ))}
            </div>
          )}
          <div class="stack">
            <b class="small">班次密度</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([1, 2, 3] as const).map((n) => (
                <Btn key={n} small kind={serv === n ? "primary" : "ghost"} onClick={() => act("setService", { level: n }, "已調整班次")}>
                  {SERVICE[n]}
                </Btn>
              ))}
            </div>
            <p class="small dim">班次越密運能越大，但車輛成本也越高（×1／×1.25／×1.6）。運能夠用就好；利用率常年低於 50% 代表編成買太多。</p>
          </div>
          <div class="stack">
            <b class="small">站前導流契約（商場客流加成）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([0, 1, 2] as const).map((n) => (
                <Btn key={n} small kind={contract === n ? "primary" : "ghost"} onClick={() => act("setContract", { tier: n }, "已調整契約")}>
                  {n === 0 ? "不簽" : n === 1 ? `標準 +1.5%（${money(RAIL.contractFee[1]!)}/日）` : `加強 +3%（${money(RAIL.contractFee[2]!)}/日）`}
                </Btn>
              ))}
            </div>
            <p class="small dim">要通車營運中才有效，加成依車站數打折，最多 +4%（和其他客流加成共用上限）。商場越大越划算，小商場可能比協力費還少。</p>
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="link">
      <CardPanel s={s} v={v} act={act} />
      </VTab>
      <VTab id="link">
      <Card title="🤝 事業協同" right={<Chip tone={adBoards + syn.pkgHotels > 0 || estLift > 0 ? "green" : "dim"}>{adBoards + syn.pkgHotels > 0 || estLift > 0 ? "有合作" : "尚無合作"}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">車廂看板（廣告）</small>
              <b>{adBoards} 面</b>
            </div>
            <div>
              <small class="dim">旅客套票（飯店）</small>
              <b>{syn.pkgHotels} 間</b>
            </div>
            <div>
              <small class="dim">累計租金／分潤</small>
              <b>
                {money(st.earned?.ads ?? 0)}／{money(st.earned?.pkg ?? 0)}
              </b>
            </div>
            <div>
              <small class="dim">待入帳</small>
              <b>{money((st.inbox?.ads ?? 0) + (st.inbox?.pkg ?? 0))}</b>
            </div>
            <div>
              <small class="dim">沿線大樓（不動產）</small>
              <b>
                {input.estBuildings} 棟・通勤 +{(estLift * 100).toFixed(1)}%
              </b>
            </div>
          </div>
          <p class="small dim">
            同集團不動產在「有你車站的縣」蓋好的駅前大樓、住宅街大樓會帶來新住民與上班族：每棟通勤需求 +{(ESTATE_RAIL.front * 100).toFixed(1)}%／+{(ESTATE_RAIL.town * 100).toFixed(1)}%（依該縣車站占全線比例，最多 +{Math.round(ESTATE_RAIL.cap * 100)}%）。不轉錢，只增加載客；郊外大樓沒有效果。
          </p>
          <p class="small dim">
            同集團的廣告事業可以租你的電車車廂掛看板，付你每面「名目廣告收入」的 {Math.round(SYN.carRentRate * 100)}%（載客越多越多）；同縣的飯店開了旅客套票，你的行楽客會多 {Math.round(SYN.pkgRailLift * 100)}%（最多算 {SYN.pkgRailMax} 間），飯店把休閒客房費的 {Math.round(SYN.pkgFeeRate * 100)}% 分給你。電車上的廣告色塊與月台的套票旗就是這兩項合作。
          </p>
        </div>
      </Card>
      </VTab>
    </>
  );
}

/** 交通卡：卡名、發卡櫃台、折扣檔位（規則見 shared/src/game/railCard.ts） */
function CardPanel({ s, v, act }: { s: DeepSceneProps["s"]; v: GState; act: (a: string, args: Record<string, unknown>, ok: string) => unknown }) {
  const st = railOf(v);
  const card = cardOfRail(v);
  const counters = assetOf(v, "counter");
  const def = SPECS.rail!.assets.find((a) => a.id === "counter")!;
  const max = def.max(s.level);
  const tier = card?.tier ?? 1;
  const partners = railCardPartnersFrom(s.ventures as Record<string, GState | undefined>);
  const fx = cardEffect(card, counters, partners);
  const [name, setName] = useState(card?.name ?? "");
  const locked = s.level < CARD_TRANSIT.minLevel ? `商場 Lv${CARD_TRANSIT.minLevel} 起可設` : !st.line || assetOf(v, "tracks") < 1 ? "要先取得路線並蓋好區間" : counters + orderedOf(v, "a:counter") >= max ? "已達上限" : null;
  return (
    <Card title={`💳 ${card?.name ?? "交通卡"}`} right={<Chip tone={counters > 0 ? "green" : "dim"}>{counters > 0 ? `持卡 ${Math.round(fx.share * 100)}%` : "尚未發行"}</Chip>}>
      <div class="stack">
        <div class="kv-grid">
          <div>
            <small class="dim">發卡櫃台</small>
            <b>
              {counters}／{max} 座
            </b>
          </div>
          <div>
            <small class="dim">持卡乘客</small>
            <b>{Math.round(fx.share * 100)}%（目標 {Math.round(cardTargetShare(counters) * 100)}%）</b>
          </div>
          <div>
            <small class="dim">昨日刷卡</small>
            <b>{(card?.swipes ?? 0).toLocaleString("en-US")} 次</b>
          </div>
          <div>
            <small class="dim">櫃台維持費</small>
            <b>{money(fx.upkeep)}／日</b>
          </div>
        </div>
        <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Coming v={v} slot="a:counter" day={dayOfTick(s.tick)} />
          <Btn small kind="primary" disabled={!!locked} onClick={() => act("buyCounter", {}, "已增設發卡櫃台")}>
            {locked ?? `增設發卡櫃台 ${money(def.cost)}`}
          </Btn>
        </div>
        {counters > 0 && (
          <>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <input class="input" value={name} maxLength={CARD_TRANSIT.nameMax} placeholder="替交通卡取個名字" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
              <Btn small disabled={!cleanCardName(name) || name.trim() === (card?.name ?? "")} onClick={() => act("nameCard", { name }, "已命名")}>
                命名
              </Btn>
            </div>
            <div class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <Btn small kind={card?.interop === 1 ? "primary" : "ghost"} onClick={() => act("setCardInterop", { on: card?.interop !== 1 }, card?.interop === 1 ? "已停止互通" : "已開啟互通")}>
                🔗 點數互通：{card?.interop === 1 ? "開" : "關"}
              </Btn>
              <span class="small dim">
                {card?.interop !== 1 ? "開了之後，同集團的金融點數卡、科技支付也開互通，持卡乘客搭得更多。" : partners.finance || partners.tech ? `夥伴：${[partners.finance ? "金融點數卡" : "", partners.tech ? "科技支付" : ""].filter(Boolean).join("、")}（需求再 +${Math.round(((partners.finance ? CARD_TRANSIT.interop.liftFinance : 0) + (partners.tech ? CARD_TRANSIT.interop.liftTech : 0)) * 100)}%×持卡率）。累計收到點數結算 ${money(st.earned?.card ?? 0)}` : "還沒有夥伴：到金融或科技事業頁也開啟互通（金融要有卡友、科技要有支付營運中心）。"}
              </span>
            </div>
            <b class="small">折扣檔位</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([0, 1, 2] as const).map((n) => (
                <Btn key={n} small kind={tier === n ? "primary" : "ghost"} onClick={() => act("setCard", { tier: n }, "已調整折扣")}>
                  {CARD_TRANSIT.tierNames[n]}
                </Btn>
              ))}
            </div>
            <p class="small dim">
              持卡乘客搭得多（需求 +{Math.round(CARD_TRANSIT.lift[tier]! * 100)}%×持卡率）、但運賃打折（−{Math.round(CARD_TRANSIT.discount[tier]! * 100)}%×持卡率）。運能吃緊時多出來的客人載不動，折扣就是純虧；折扣越高不代表越賺。
            </p>
          </>
        )}
        {counters === 0 && <p class="small dim">交通卡要有發卡櫃台才發行：每座櫃台讓 25% 乘客改用卡（最多 75%），持卡乘客搭得多、運賃打折。卡名自己取。</p>}
      </div>
    </Card>
  );
}
