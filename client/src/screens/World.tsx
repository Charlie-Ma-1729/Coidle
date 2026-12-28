import { useEffect, useState } from "preact/hooks";
import { TrollScalePick } from "../ui/TrollScalePick";
import { GEO_PREF_BY_ID, stationLonLat, METRO_NAME, SITE_ZONES, SITE_ZONE_IDS, STATION_TIER_NAME, STATION_TYPE_NAME, zoneOfStation, stationById, ALLIANCE_MAX_ACTIVE, RELATED_BLOCK_TEXT, AFFIL_SHIP, affiliateShipping, stationKm, TIME_SCALE, BOARDS, COMPETE_SELF_MULT, COMPETE_TARGET_MULT, PERSONAS, canCompete, competeCostScouted, COMPETE_SCOUT_COST, COMPETE_SCOUT_DISCOUNT, CATEGORY_BY_ID, TRADE_FEE, TRADE_MAX_GOODS, TRADE_MIN_FUNDS, TRADE_MIN_GOODS, categoryHasStock, tradeLimits, UNDERCURRENT, ROWDY_MIN_LEVEL, rowdyCost, ROWDY_SCALES, type RowdyScale, SMEAR_MIN_LEVEL, SMEAR_TOPICS, smearCost, TROLL_MIN_LEVEL, TROLL_SCALES, type TrollScale, trollCost, moleCost, GUARDS, PR_DEPTS, INTEL_DEPTS, type MoleReport, MOLE_STAY_MS, LEGAL_DEPTS, TAX_MIN_LEVEL, probeCost, EVASION, SIC_COST, EXPOSE_GROUP_COST, boardValue, jointPromoCost, rankEntries, type BoardId, type DirectoryEntry, type SeasonResult, placeName, type PrefId } from "@coidle/shared";
import { api, type AllianceView, type WorldView } from "../api";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { GeoMapView } from "../ui/geomap/GeoMapView";
import { AreaMap, areaOfStation, type AreaKey } from "../components/AreaMap";
import type { GeoPin } from "../ui/geomap/types";
import { gameDeadlineAtMs, moneyShort } from "../format";
import { hubRequest, mallId, shadowTarget, state, toast, worldFocus } from "../store";
import { serverTickNow } from "../serverTime";
import { confirmThen, ask } from "../components/ConfirmHost";

const DAY = 86_400_000;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

function valueText(e: DirectoryEntry, board: BoardId): string {
  const v = boardValue(e, board);
  return board === "revenue" ? moneyShort(v) : v.toFixed(1);
}

/** 對其他商場的支援：送錢、調貨（有手續費與每日上限，伺服器會擋） */
function TradePanel({ entry, onDone }: { entry: DirectoryEntry; onDone: () => void }) {
  const s = state.value!;
  const lim = tradeLimits(s.level);
  const transit = affiliateShipping(s.site && entry.station ? stationKm(s.site.station, entry.station) : undefined, 0);
  const [amount, setAmount] = useState(String(Math.min(100_000, lim.fundsPerTx)));
  const stocked = s.shops.filter((x) => x.mode === "direct" && !x.tenant && categoryHasStock(CATEGORY_BY_ID[x.category]!) && x.stock >= TRADE_MIN_GOODS * 2);
  const [shopId, setShopId] = useState(stocked[0]?.id ?? "");
  const [qty, setQty] = useState("50");
  const [busy, setBusy] = useState(false);
  const go = async (fn: (id: number) => Promise<unknown>, ok: string) => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      await fn(id);
      toast(ok, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ marginTop: "6px" }}>
      {entry.stockouts > 0 && <p class="small">⚠️ 對方有 <b>{entry.stockouts}</b> 間店缺貨中{entry.stockoutCats?.length ? <>（缺：<b>{entry.stockoutCats.join("、")}</b>）</> : ""}，調貨給他們能解燃眉之急。</p>}
      <p class="small dim">
        轉出的量對方只會收到 {Math.round((1 - TRADE_FEE) * 100)}%。單筆最多 {moneyShort(lim.fundsPerTx)}、每天最多 {moneyShort(lim.fundsPerDay)}；調貨最多轉出庫存的一半（{TRADE_MIN_GOODS}–{TRADE_MAX_GOODS} 份）。
        {entry.key.startsWith("m:") && ` 貨要在途 ${transit.gameHours} 遊戲小時（約 ${Math.round((transit.gameHours * 60) / TIME_SCALE)} 分鐘）才到。`}
      </p>
      <div class="row">
        <input type="number" min={TRADE_MIN_FUNDS} step={10_000} value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} style={{ width: "110px" }} />
        <Btn small disabled={busy} onClick={() => confirmThen(`送 ${moneyShort(Number(amount))} 給「${entry.name}」？\n送出就拿不回來。`, () => go((id) => api.tradeFunds(id, entry.key, Number(amount)), "資金已送出"))}>
          💴 送資金
        </Btn>
      </div>
      {stocked.length > 0 ? (
        <div class="row">
          <select value={shopId} onChange={(e) => setShopId((e.target as HTMLSelectElement).value)}>
            {stocked.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}（庫存 {Math.floor(x.stock)}）
              </option>
            ))}
          </select>
          <input type="number" min={TRADE_MIN_GOODS} max={TRADE_MAX_GOODS} value={qty} onInput={(e) => setQty((e.target as HTMLInputElement).value)} style={{ width: "70px" }} />
          <Btn small disabled={busy || !shopId} onClick={() => confirmThen(`調貨給「${entry.name}」？\n送出就拿不回來。`, () => go((id) => api.tradeGoods(id, entry.key, shopId, Number(qty)), "貨已送出"))}>
            📦 調貨
          </Btn>
        </div>
      ) : (
        <p class="small dim">你的店庫存不夠多，暫時沒有可以調出去的貨。</p>
      )}
    </div>
  );
}

/** 關係企業調貨：付運費、依距離在途、有冷卻 */
function AffiliatePanel({ entry, onDone }: { entry: DirectoryEntry; onDone: () => void }) {
  const s = state.value!;
  const stocked = s.shops.filter((x) => x.mode === "direct" && !x.tenant && categoryHasStock(CATEGORY_BY_ID[x.category]!) && x.stock >= TRADE_MIN_GOODS * 2);
  const [shopId, setShopId] = useState(stocked[0]?.id ?? "");
  const [qty, setQty] = useState("50");
  const [busy, setBusy] = useState(false);
  const shop = stocked.find((x) => x.id === shopId) ?? stocked[0];
  if (!shop) return <p class="small dim">你的店庫存不夠多，暫時沒有可以調出去的貨。</p>;
  const cat = CATEGORY_BY_ID[shop.category]!;
  const km = s.site && entry.station ? stationKm(s.site.station, entry.station) : undefined;
  const q = affiliateShipping(km, Number(qty) * cat.refPrice * cat.costRatio);
  const send = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`調貨 ${qty} 個給「${entry.name}」？\n送出就拿不回來。`))) return;
    setBusy(true);
    try {
      const r = await api.tradeGoods(id, entry.key, shop.id, Number(qty));
      toast(`貨已出發，約 ${Math.max(1, Math.round(((r.arrivesAt ?? Date.now()) - Date.now()) / 60_000))} 分鐘後送達`, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ marginTop: "6px" }}>
      <p class="small dim">
        關係企業調貨：{km === undefined ? "距離不明" : `相距約 ${q.km} 公里`}，運費 {moneyShort(q.fee)}，在途 {q.gameHours} 遊戲小時（約 {Math.round((q.gameHours * 60) / TIME_SCALE)} 分鐘）。每座商場 {AFFIL_SHIP.cooldownMs / 3_600_000} 小時只能送一次；最多轉出庫存的一半（{TRADE_MIN_GOODS}–{TRADE_MAX_GOODS} 份）。
      </p>
      <div class="row">
        <select value={shop.id} onChange={(e) => setShopId((e.target as HTMLSelectElement).value)}>
          {stocked.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}（庫存 {Math.floor(x.stock)}）
            </option>
          ))}
        </select>
        <input type="number" min={TRADE_MIN_GOODS} max={TRADE_MAX_GOODS} value={qty} onInput={(e) => setQty((e.target as HTMLInputElement).value)} style={{ width: "70px" }} />
        <Btn small disabled={busy} onClick={() => void send()}>
          🚚 調貨
        </Btn>
      </div>
    </div>
  );
}

/** 商戰搶客：只能找等級相近的商場，或以小打大 */
function CompetePanel({ entry, shieldedUntil, scoutedUntil, onDone, defaultPersona }: { entry: DirectoryEntry; shieldedUntil: number; scoutedUntil: number; onDone: () => void; defaultPersona?: string }) {
  const s = state.value!;
  const [persona, setPersona] = useState<string>(defaultPersona ?? "tourist");
  const [busy, setBusy] = useState(false);
  const allowed = canCompete(s.level, entry.level);
  const shielded = shieldedUntil > Date.now();
  const scouted = scoutedUntil > Date.now();
  const cost = competeCostScouted(s.level, scouted);
  const scout = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`刺探「${entry.name}」？\n費用立刻支付，不能取消。`))) return;
    setBusy(true);
    try {
      const r = await api.scout(id, entry.key);
      toast(`刺探「${r.target}」成功：搶客費用 ${Math.round(COMPETE_SCOUT_DISCOUNT * 10)} 折`, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  const go = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`對「${entry.name}」辦搶客促銷？\n費用立刻支付，不能取消。`, { danger: true }))) return;
    setBusy(true);
    try {
      const r = await api.compete(id, entry.key, persona);
      toast(`對「${r.target}」辦了搶客促銷`, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ marginTop: "6px" }}>
      <p class="small dim">
        ⚔️ 商戰：針對某一類客人辦促銷。你們那類客人 ×{COMPETE_SELF_MULT}、對方 ×{COMPETE_TARGET_MULT}（約 1 遊戲日）；有冷卻與每日上限。只能找等級相近的商場，或以小打大。
      </p>
      {!allowed ? (
        <p class="small">你們（Lv.{s.level}）比對方（Lv.{entry.level}）大太多，不能出手。</p>
      ) : (
        <div class="row">
          <select value={persona} onChange={(e) => setPersona((e.target as HTMLSelectElement).value)}>
            {PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Btn small kind="danger" disabled={busy || shielded} onClick={() => void go()}>
            {shielded ? "對方保護期中" : `辦搶客促銷 ${moneyShort(cost)}${scouted ? "（情報折扣）" : ""}`}
          </Btn>
          <Btn small disabled={busy || scouted} onClick={() => void scout()} title={`情報有效期間搶客費用 ${Math.round(COMPETE_SCOUT_DISCOUNT * 10)} 折（約 2 遊戲日）`}>
            {scouted ? "🕵️ 情報有效" : `🕵️ 刺探 ${moneyShort(COMPETE_SCOUT_COST)}`}
          </Btn>
        </div>
      )}
      {UNDERCURRENT.enabled && s.level >= ROWDY_MIN_LEVEL && (
        <div class="row">
          <Btn small onClick={() => ((shadowTarget.value = entry.key), (hubRequest.value = { hub: "shadow", tab: "act" }))}>
            🌒 暗中出手…
          </Btn>
        </div>
      )}
    </div>
  );
}

/** 派人鬧場（暗潮湧動）：和搶客共用冷卻與對方保護期 */
export function RowdyButton({ entry, shielded, onDone }: { entry: DirectoryEntry; shielded: boolean; onDone: () => void }) {
  const s = state.value!;
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState<RowdyScale>(2);
  if (!UNDERCURRENT.enabled || s.level < ROWDY_MIN_LEVEL || entry.level < ROWDY_MIN_LEVEL) return null;
  const cost = Math.round(rowdyCost(s.level) * ROWDY_SCALES[scale].cost);
  const go = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`派人去「${entry.name}」鬧事？\n費用 ${moneyShort(cost)}，派出去就叫不回來。`, { danger: true }))) return;
    setBusy(true);
    try {
      const r = await api.rowdy(id, entry.key, scale);
      toast(`人已經派去「${r.target}」了`, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="row">
      <div class="seg" role="group" aria-label="鬧場規模">
        {([1, 2, 3] as const).map((n) => (
          <button key={n} type="button" class={scale === n ? "active" : ""} aria-pressed={scale === n} onClick={() => setScale(n)}>
            <b>{ROWDY_SCALES[n].name}</b>
          </button>
        ))}
      </div>
      <Btn small kind="danger" disabled={busy || shielded} onClick={() => void go()}>
        🥷 派人鬧場 {moneyShort(cost)}
      </Btn>
      <span class="small dim">對方不處理就越鬧越大：客人流失、整潔與口碑下滑、店面停業，最長一天。人越多傷害越大，也越容易被查出來。警察當場抓到人、查出主使的話要賠償並掉口碑。得手後 4 小時內可以到「做文章」把這場亂子寫出去。</span>
    </div>
  );
}

/** 做文章（暗潮湧動）：拿對方的狀況爆料 */
export function SmearButton({ entry, shielded, onDone }: { entry: DirectoryEntry; shielded: boolean; onDone: () => void }) {
  const s = state.value!;
  const [busy, setBusy] = useState(false);
  const [picked, setTopic] = useState<string>("");
  const [leads, setLeads] = useState<string[] | null>(null);
  useEffect(() => {
    const id = mallId.value;
    if (id !== null && UNDERCURRENT.enabled) void api.leads(id, entry.key).then((r) => setLeads(r.topics), () => setLeads([]));
  }, [entry.key, shielded]);
  if (!UNDERCURRENT.enabled || s.level < SMEAR_MIN_LEVEL || entry.level < SMEAR_MIN_LEVEL) return null;
  // 只列手上有線索的題材（社群抱怨或內線）
  const issues = SMEAR_TOPICS.filter((t) => leads?.includes(t.id));
  if (issues.length === 0) return <span class="small dim">📣 手上沒有對方的把柄：看看社群上有沒有人抱怨，或收買內線。</span>;
  const topic = issues.some((t) => t.id === picked) ? picked : issues[0]!.id;
  const go = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`放出「${entry.name}」的料？\n費用立刻支付，不能撤回。`, { danger: true }))) return;
    setBusy(true);
    try {
      const r = await api.smear(id, entry.key, topic);
      toast(`「${r.target}」的料放出去了`, "ok");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack">
      <div class="row">
        <select aria-label="爆料內容" value={topic} onChange={(e) => setTopic((e.target as HTMLSelectElement).value)}>
          {issues.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <Btn small kind="danger" disabled={busy || (shielded && topic !== "rowdy")} onClick={() => void go()}>
          📣 做文章 {moneyShort(smearCost(s.level))}
        </Btn>
      </div>
      <span class="small dim">趁對方出狀況時把事情鬧大。</span>
    </div>
  );
}

/** 水軍與內鬼（暗潮湧動） */
export function TrollMoleRow({ entry, shielded, onDone }: { entry: DirectoryEntry; shielded: boolean; onDone: () => void }) {
  const s = state.value!;
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<MoleReport | null>(null);
  const [scale, setScale] = useState<TrollScale>(1);
  const [until, setUntil] = useState(0);
  const [settling, setSettling] = useState(0);
  useEffect(() => {
    const id = mallId.value;
    if (id !== null && UNDERCURRENT.enabled) void api.leads(id, entry.key).then((r) => (setReport(r.report), setUntil(r.until), setSettling(r.cases?.moleUntil ?? 0)), () => undefined);
  }, [entry.key]);
  if (!UNDERCURRENT.enabled || s.level < TROLL_MIN_LEVEL || entry.level < TROLL_MIN_LEVEL) return null;
  const run = async (fn: (id: number) => Promise<void>) => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      await fn(id);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack">
      <TrollScalePick value={scale} onChange={setScale} />
      <div class="row">
        <Btn small kind="danger" disabled={busy || shielded} onClick={() => confirmThen(`對「${entry.name}」洗負評？\n費用立刻支付，不能取消；被查到口碑會重挫。`, () => run(async (id) => toast(`「${(await api.troll(id, entry.key, scale)).target}」的負評開始湧出`, "ok")), { danger: true })}>
          📱 洗負評 {moneyShort(Math.round(trollCost(s.level) * TROLL_SCALES[scale].cost))}
        </Btn>
        <Btn small kind="danger" disabled={busy || shielded || settling > 0} onClick={() => confirmThen(`派人收買「${entry.name}」的內線？\n費用立刻支付，不能取消。`, () => run(async (id) => { setSettling((await api.mole(id, entry.key)).until); toast("人派過去了，混熟了再回報", "ok"); }), { danger: true })}>
          🕵️ 收買內線 {moneyShort(moleCost(s.level))}
        </Btn>
      </div>
      {settling > 0 && <span class="small">🕵️ 內線還在想辦法混熟，{waitText(settling)}有消息。</span>}
      {report && (
        <div class="small tenant">
          <b>🕵️ 內線回報</b>
          <span class="dim">（還能潛伏約 {Math.max(1, Math.ceil((until - Date.now()) / 3_600_000))} 小時，內容即時更新）</span>
          <p>{report.topics.length ? `現在爆「${SMEAR_TOPICS.filter((t) => report.topics.includes(t.id)).map((t) => t.name).join("、")}」會是真的` : "目前沒什麼把柄"}{report.details.length ? `：${report.details.join("、")}` : ""}</p>
          <p>防衛：{GUARDS[report.guard]!.name}、{PR_DEPTS[report.pr]!.name}、{INTEL_DEPTS[report.intel]!.name}、{LEGAL_DEPTS[report.legal]!.name}</p>
          {report.plans.length > 0 && <p>動向：{report.plans.join("、")}</p>}
          {report.crews.length > 0 && <p>班表：{report.crews.join("、")}</p>}
          {report.shady.length > 0 && <p>檯面下：{report.shady.join("、")}</p>}
        </div>
      )}
      <span class="small dim">町聲上正吵到這兩家時，水軍會到那串底下幫腔或圍剿。洗負評被查到是雇人寫的，口碑會重挫。收買內線成功會潛伏 3 個遊戲日，期間對同一家出手比較不會被查到、效果也略強；有被識破的風險。</span>
    </div>
  );
}

/** 還要多久（真實時間） */
const waitText = (until: number): string => {
  const min = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return min >= 60 ? `約 ${Math.ceil(min / 60)} 小時後` : `約 ${min} 分鐘後`;
};

/** 查帳與檢舉（暗潮湧動） */
export function ProbeRow({ entry, onDone }: { entry: DirectoryEntry; onDone: () => void }) {
  const s = state.value!;
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<{ until: number; tier: number | null } | null>(null);
  const [exposing, setExposing] = useState(0);
  useEffect(() => {
    const id = mallId.value;
    if (id !== null && UNDERCURRENT.enabled && s.level >= TAX_MIN_LEVEL) void api.leads(id, entry.key).then((r) => (setProbe(r.cases?.probe ?? null), setExposing(r.cases?.exposeUntil ?? 0)), () => undefined);
  }, [entry.key]);
  if (!UNDERCURRENT.enabled || s.level < TAX_MIN_LEVEL) return null;
  const tier = probe?.tier ?? null;
  const probing = !!probe && probe.tier === null;
  const call = async (fn: (id: number) => Promise<void>) => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      await fn(id);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="row">
      <Btn small disabled={busy || probing} onClick={() => confirmThen(`委託徵信社查「${entry.name}」的帳？\n費用不退。`, () => call(async (id) => { setProbe({ until: (await api.probe(id, entry.key)).until, tier: null }); toast("委託徵信社了", "ok"); }))}>
        🧾 查帳 {moneyShort(probeCost(s.level))}
      </Btn>
      {probing && <span class="small">徵信社查帳中，{waitText(probe!.until)}回報</span>}
      {tier !== null && <span class="small">{tier > 0 ? `帳很可疑，像是「${EVASION[tier]!.name}」` : "沒查到東西"}</span>}
      {(s.group || s.inGroup) && (
        <Btn small kind="danger" disabled={busy || exposing > 0} onClick={() => confirmThen(`把「${entry.name}」的料交給媒體？\n費用立刻支付，不能撤回。`, () => call(async (id) => { setExposing((await api.expose(id, entry.key)).until); toast("料交給媒體了，查證要時間", "ok"); }), { danger: true })}>
          📰 爆集團黑料 {moneyShort(EXPOSE_GROUP_COST)}
        </Btn>
      )}
      {s.ties?.official && (
        <Btn small kind="danger" disabled={busy} onClick={() => confirmThen(`請官員關照「${entry.name}」？\n費用立刻支付，不能撤回。`, () => call(async (id) => { await api.sic(id, entry.key); toast("招呼打過了，等公部門動作", "ok"); }), { danger: true })}>
          🤝 請官員關照 {moneyShort(SIC_COST)}
        </Btn>
      )}
      {!!tier && (
        <Btn small kind="danger" disabled={busy} onClick={() => confirmThen(`向國稅局檢舉「${entry.name}」？\n送出後不能撤回。`, () => call(async (id) => { await api.tip(id, entry.key); setProbe(null); toast("檢舉信寄出了，國稅局受理要些時間", "ok"); }), { danger: true })}>
          📮 向國稅局檢舉
        </Btn>
      )}
    </div>
  );
}

const MAP_AREAS = [["japan", "日本"], ["okinawa", "沖繩"], ["karafuto", "樺太"], ["taiwan", "台灣"], ["nanyo", "南洋"]] as const;

/** 全服公開的商場名錄：排行榜、賽季與歷屆成績 */
export type WorldPart = "dir" | "season" | "coop";

export function World({ part }: { part?: WorldPart } = {}) {
  const show = (x: WorldPart) => !part || part === x;
  const s = state.value;
  const [view, setView] = useState<WorldView | null>(null);
  const [err, setErr] = useState("");
  const [board, setBoard] = useState<BoardId>("score");
  /** 名錄的地區篩選（階段 7.5i）：氣候區或都市圈名稱；空＝全部 */
  const [area, setArea] = useState("");
  const [showMap, setShowMap] = useState(false);
  const [mapArea, setMapArea] = useState<"japan" | AreaKey>("japan");
  const [open, setOpen] = useState<string | null>(null);
  const [alliances, setAlliances] = useState<AllianceView[]>([]);
  /** 和你有共同經營者的商場（關係企業）：不能聯名、貿易、搶客 */
  const [related, setRelated] = useState<string[]>([]);
  const [scouts, setScouts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [focusPersona, setFocusPersona] = useState<{ key: string; persona?: string } | null>(null);

  const loadScouts = () => {
    const id = mallId.value;
    if (id !== null) void api.scouts(id).then((r) => setScouts(r.scouts), () => undefined);
  };
  const load = () => {
    loadScouts();
    return api.world().then(
      (v) => {
        setView(v);
        setErr("");
      },
      (e) => setErr(e instanceof Error ? e.message : "讀取失敗"),
    );
  };
  const loadAlliances = () => {
    const id = mallId.value;
    if (id === null) return Promise.resolve();
    return api.alliances(id).then(
      (r) => {
        setAlliances(r.alliances);
        setRelated(r.related ?? []);
      },
      () => undefined,
    );
  };
  useEffect(() => {
    void load();
    void loadAlliances();
  }, []);
  // 從待辦中心的「反擊」進來：直接展開對方，並預選被搶走的客群
  useEffect(() => {
    const f = worldFocus.value;
    if (!f || !view) return;
    setOpen(f.key);
    setFocusPersona(f);
    worldFocus.value = null;
    setTimeout(() => document.getElementById(`world-${f.key}`)?.scrollIntoView({ block: "center" }), 50);
  }, [view]);

  /** 跨商場的行動：成功就更新協議列表，失敗把原因顯示出來 */
  const act = async (fn: (id: number) => Promise<{ alliances: AllianceView[] } & { cost?: number }>, okText: string) => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      const r = await fn(id);
      setAlliances(r.alliances);
      toast(okText, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!s) return null;
  const mine = `m:${mallId.value}`;
  const rankedAll = view ? rankEntries(view.entries, board) : [];
  const myRank = rankedAll.findIndex((e) => e.key === mine) + 1;
  const siteOf = (e: DirectoryEntry) => stationById(e.station);
  const zoneName = (e: DirectoryEntry): string => {
    const st = siteOf(e);
    return st ? SITE_ZONES[zoneOfStation(st)!]?.name ?? "" : "";
  };
  // 氣候區全部列出（還沒有商場的也看得到），都市圈只列有商場的
  const areas = [...new Set([...SITE_ZONE_IDS.map((z) => SITE_ZONES[z].name), ...rankedAll.flatMap((e) => { const st = siteOf(e); return st ? [METRO_NAME[st.metro]] : []; })].filter(Boolean))];
  const ranked = area ? rankedAll.filter((e) => { const st = siteOf(e); return !!st && (zoneName(e) === area || METRO_NAME[st.metro] === area); }) : rankedAll;
  const seenPref: Record<string, number> = {};
  const mapPins: GeoPin[] = ranked.flatMap((e) => {
    const st = siteOf(e);
    if (!st) return [];
    const k = (seenPref[st.id] = (seenPref[st.id] ?? 0) + 1) - 1;
    const base = GEO_PREF_BY_ID[st.pref as PrefId];
    const at = stationLonLat(st.id, k) ?? (base && { lon: base.lon, lat: base.lat });
    if (!at) return [];
    if ((areaOfStation(st) ?? "japan") !== mapArea) return [];
    return [{ id: e.key, lon: at.lon, lat: at.lat, icon: "station" as const, color: e.key === mine ? 0xff5fa2 : 0x4ad0e0, label: e.name, sub: `${st.name}站`, size: e.key === mine ? 1.4 : 1, priority: e.key === mine ? 5 : 0 }];
  });
  const daysLeft = view ? Math.max(0, Math.ceil((view.season.end - view.now) / DAY)) : 0;
  const last: SeasonResult | undefined = view?.history[0];

  return (
    <>
      {show("dir") && <Card
        title="🌐 商場名錄"
        right={
          <Btn small onClick={() => void load()}>
            重新整理
          </Btn>
        }
      >
        {err && <p class="small" style={{ color: "var(--red, #ff6b6b)" }}>{err}</p>}
        {!view && !err && <Empty>讀取中…</Empty>}
        {view && (
          <div class="stack">
            <p class="small">
              第 <b>{view.season.index + 1}</b> 季・還有 <b>{daysLeft}</b> 天結算。每季結算時，前三名與符合資格的參賽商場會收到獎金與稱號。
            </p>
            {myRank > 0 && (
              <p class="small">
                你的商場目前在「{BOARDS.find((b) => b.id === board)?.name}」排名 <b>第 {myRank}</b>／{rankedAll.length}。
              </p>
            )}
            <p class="small dim">這裡只看得到公開資料：名稱、等級、星級、評分、口碑、近 30 天營收與店數。對方的資金與經營細節看不到。</p>
          </div>
        )}
      </Card>}

      {show("coop") && <Card title="🤝 聯名協議" right={<Chip tone="dim">{alliances.filter((a) => a.status === "active").length}／{ALLIANCE_MAX_ACTIVE}</Chip>}>
        {alliances.length === 0 ? (
          <Empty>還沒有聯名。到下面的名錄點一座商場，邀請他們聯名：雙方互相導客（客流 +3%），還能一起辦聯名活動。</Empty>
        ) : (
          <div class="stack">
            <p class="small dim">
              好處：每份生效中的協議客流 +3%（和商戰合作協議合計最多 +6%）；「聯名活動」花 {moneyShort(jointPromoCost(s.level))}，半個遊戲日內全客群再 +10%，營收多出來的部分通常高於花費（日營收越高越划算）。</p>
            {alliances.map((a) => {
              const nowMs = view?.now ?? Date.now();
              const nowTick = serverTickNow(s, Date.now()) ?? s.tick;
              const cd = Math.max(0, a.jointReadyAt - nowMs);
              return (
                <div class="tenant" key={a.id}>
                  <div class="row between">
                    <b>
                      🏬 {a.partnerName}
                    </b>
                    <Chip tone={a.status === "active" ? "green" : "amber"}>{a.status === "active" ? "生效中" : a.direction === "in" ? "對方邀請你" : "已送出邀請"}</Chip>
                  </div>
                  <p class="small dim">
                    {a.status === "active" ? `${gameDeadlineAtMs(a.until, nowMs, nowTick)} 到期` : `${gameDeadlineAtMs(a.until, nowMs, nowTick)} 前有效，逾時視為婉拒`}
                  </p>
                  <div class="row">
                    {a.status === "pending" && a.direction === "in" && (
                      <>
                        <Btn small kind="primary" disabled={busy} onClick={() => void act((id) => api.respondAlliance(id, a.id, true), "簽下聯名協議")}>
                          接受
                        </Btn>
                        <Btn small disabled={busy} onClick={() => void act((id) => api.respondAlliance(id, a.id, false), "已婉拒")}>
                          婉拒
                        </Btn>
                      </>
                    )}
                    {a.status === "pending" && a.direction === "out" && (
                      <Btn small disabled={busy} onClick={() => void act((id) => api.endAlliance(id, a.id), "已取消邀請")}>
                        取消邀請
                      </Btn>
                    )}
                    {a.status === "active" && (
                      <>
                        <Btn small kind="primary" disabled={busy || cd > 0} onClick={() => confirmThen("開跑聯名活動？\n費用立刻支付，不能取消。", () => act((id) => api.jointPromo(id, a.id), "聯名活動開跑"))}>
                          {cd > 0 ? `聯名活動（${gameDeadlineAtMs(a.jointReadyAt, nowMs, nowTick)} 後可再辦）` : `辦聯名活動 ${moneyShort(jointPromoCost(s.level))}`}
                        </Btn>
                        <Btn small disabled={busy} onClick={() => confirmThen(`結束和「${a.partnerName}」的聯名協議？`, () => void act((id) => api.endAlliance(id, a.id), "已結束聯名"))}>
                          結束協議
                        </Btn>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>}

      {view && show("dir") && (
        <Card>
          <nav class="zones" aria-label="排行榜">
            {BOARDS.map((b) => (
              <button key={b.id} class={`zone-tab ${board === b.id ? "active" : ""}`} onClick={() => setBoard(b.id)}>
                {b.icon} {b.name}
              </button>
            ))}
          </nav>
          {areas.length > 0 && (
            <div class="row" style={{ gap: "6px", marginTop: "8px", flexWrap: "wrap" }} data-testid="world-area-filter">
              <select value={area} onChange={(ev) => setArea((ev.target as HTMLSelectElement).value)}>
                <option value="">全部地區</option>
                {areas.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <Btn small kind={showMap ? "primary" : undefined} onClick={() => setShowMap(!showMap)}>
                🗾 {showMap ? "收起地圖" : "地圖圖釘"}
              </Btn>
            </div>
          )}
          {showMap && (
            <div style="margin-top:8px" data-testid="world-map">
              <div class="row" style={{ gap: "4px", flexWrap: "wrap", marginBottom: "6px" }}>
                {MAP_AREAS.map(([id, label]) => (
                  <Btn key={id} small kind={mapArea === id ? "primary" : undefined} onClick={() => setMapArea(id)}>
                    {label}
                  </Btn>
                ))}
              </div>
              {mapArea === "japan" ? (
                <div style="height:min(44vh,360px);min-height:240px;position:relative">
                  <GeoMapView groupBy="prefecture" pins={mapPins} view="japan" layers={{ prefLabels: false }} controls={{ japan: true, kinki: true }} ariaLabel="名錄地圖：各商場所在的車站" />
                </div>
              ) : (
                <AreaMap area={mapArea} rows={[]} extra={mapPins} onPick={() => {}} />
              )}
            </div>
          )}
          <div class="stack" style={{ marginTop: "8px" }}>
            {ranked.map((e) => {
              const i = rankedAll.indexOf(e);
              const isMine = e.key === mine;
              return (
                <div key={e.key} id={`world-${e.key}`} class="tenant" style={isMine ? { borderColor: "var(--pink, #ff5fa2)" } : undefined}>
                  <button class="linklike" style={{ textAlign: "left", width: "100%" }} onClick={() => setOpen(open === e.key ? null : e.key)}>
                    <div class="row between">
                      <b>
                        {i + 1}. 🏬 {e.name}
                      </b>
                      <span>
                        {isMine && <Chip tone="pink">你</Chip>} {related.includes(e.key) && <Chip tone="dim">🔗 關係企業</Chip>} {(view?.shields[e.key] ?? 0) > Date.now() && <Chip tone="dim">🛡 保護中</Chip>} {e.stockouts > 0 && <Chip tone="amber">⚠️ {e.stockouts} 間缺貨</Chip>}
                      </span>
                    </div>
                    {/* 業態清單可能很長：另起一行讓它換行，放在不換行的標籤裡會把整頁撐寬 */}
                    {e.stockouts > 0 && !!e.stockoutCats?.length && <div class="small dim">缺：{e.stockoutCats.join("、")}</div>}
                    {e.group && <div class="small dim">{e.group}</div>}
                    {siteOf(e) && (
                      <div class="small dim" data-testid="world-site">
                        📍 {siteOf(e)!.name}站・{placeName(siteOf(e)!.pref)}・{STATION_TIER_NAME[siteOf(e)!.tier]}站／{STATION_TYPE_NAME[siteOf(e)!.type]}
                      </div>
                    )}
                    <div class="row between small dim">
                      <span>
                        Lv.{e.level}・{stars(e.stars)}
                      </span>
                      <span>
                        {BOARDS.find((b) => b.id === board)?.name} {valueText(e, board)}
                      </span>
                    </div>
                  </button>
                  {open === e.key && (
                    <div class="small" style={{ marginTop: "6px" }}>
                      {!s?.hq && !isMine && related.includes(e.key) && <p class="small">🔗 {RELATED_BLOCK_TEXT}。</p>}
                      {!s?.hq && !isMine && related.includes(e.key) && <AffiliatePanel entry={e} onDone={() => void load()} />}
                      {!s?.hq && !isMine && !related.includes(e.key) && <TradePanel entry={e} onDone={() => void load()} />}
                      {!s?.hq && !isMine && !related.includes(e.key) && <CompetePanel key={focusPersona?.key === e.key ? focusPersona.persona ?? "f" : "-"} entry={e} shieldedUntil={view?.shields[e.key] ?? 0} scoutedUntil={scouts[e.key] ?? 0} onDone={() => void load()} defaultPersona={focusPersona?.key === e.key ? focusPersona.persona : undefined} />}
                      {!s?.hq && !isMine && !related.includes(e.key) && (
                        <Btn
                          small
                          disabled={busy || alliances.some((a) => a.partnerKey === e.key)}
                          onClick={() => void act((id) => api.proposeAlliance(id, e.key), "已送出邀請")}
                        >
                          {alliances.some((a) => a.partnerKey === e.key) ? "已有協議或邀請" : "🤝 邀請聯名"}
                        </Btn>
                      )}
                      <p class="dim">
                        綜合分數 {e.score.toFixed(1)}・在地口碑 {e.localRep.toFixed(0)}・觀光熱度 {e.touristHeat.toFixed(0)}・近 30 天營收 {moneyShort(e.revenue30)}・{e.shops} 間店
                        {e.topCategory ? `・主力業態：${e.topCategory}` : ""}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {last && show("season") && (
        <Card title={`🏆 第 ${last.season + 1} 季結果`}>
          <ol class="small" style={{ margin: 0, paddingLeft: "18px" }}>
            {last.ranking.slice(0, 5).map((r) => (
              <li key={r.key}>
                {r.name}（Lv.{r.level}）— {r.score.toFixed(1)} 分
              </li>
            ))}
          </ol>
        </Card>
      )}

      {show("season") && <Card title="📜 我們的賽季紀錄">
        {s.world.seasons.length === 0 ? (
          <Empty>還沒有賽季成績。第一季結算後，名次與獎金會出現在這裡。</Empty>
        ) : (
          <div class="stack">
            {s.world.seasons.map((r) => (
              <p class="small" key={r.season}>
                第 {r.season + 1} 季：第 {r.rank}／{r.of} 名・<b>{r.title}</b>・獎金 {moneyShort(r.reward)}
              </p>
            ))}
          </div>
        )}
        {s.world.notices.length > 0 && (
          <div class="stack" style={{ marginTop: "8px" }}>
            {s.world.notices.slice(0, 5).map((n, i) => (
              <p class="small dim" key={i}>
                🌐 {n.text}
                {n.from && (
                  <>
                    {" "}
                    <Btn small onClick={() => { setFocusPersona({ key: n.from!, persona: n.persona }); setOpen(n.from!); setTimeout(() => document.getElementById(`world-${n.from}`)?.scrollIntoView({ block: "center" }), 50); }}>
                      反擊
                    </Btn>
                  </>
                )}
              </p>
            ))}
          </div>
        )}
      </Card>}
    </>
  );
}
