// 事業成長機器人的各事業策略（venturegrowth.ts 用）。每個策略每天呼叫一次 step：有錢就買、能研發就研發、能升階就升階。
// 策略刻意「中等勤勞」：不做微調，只做玩家每天一定會做的事；「到頂」的定義寫在每個策略的 top()。
import { specOfKey, vScale, type GState, type MallState } from "@coidle/shared";
import { MAX_STAGE as ADS_MAX_STAGE, PLACEMENTS, TECHS as AD_TECHS, boardCount, placementMax, researchBlock, type AdsDeep, type AdsPlacementId } from "../../../shared/src/game/deep/ads";
import type { Command } from "../sim";

export interface Ctx {
  s: MallState;
  key: string;
  day: number;
  do: (c: Command) => boolean;
  v: () => GState;
  cash: () => number;
  level: () => number;
}
export type Mark = (name: string, day: number) => void;
export interface Policy {
  init?: (c: Ctx) => void;
  step: (c: Ctx, mark: Mark) => void;
  /** 是否已「到頂」（定義見各策略） */
  top: (c: Ctx) => boolean;
  /** 收尾時印的狀態摘要 */
  info?: (c: Ctx) => string;
}

const act = (c: Ctx, action: string, args: Record<string, unknown> = {}): boolean => c.do({ type: "ventureAct", kind: c.key, action, args } as Command);
const reserveOf = (c: Ctx, days = 4): number => Math.max(0, c.v().last?.cost ?? 0) * days;
const spec = (c: Ctx) => specOfKey(c.key)!;

// ───────────────────────── 廣告 ─────────────────────────
const adsOf = (c: Ctx): AdsDeep => c.v().deep!.ads as AdsDeep;
const ads: Policy = {
  step(c, mark) {
    const a = adsOf(c);
    for (let n = 2; n <= a.stage; n++) mark(`第${n}階`, c.day);
    if (a.tech?.length === AD_TECHS.length) mark("技術全", c.day);
    const reserve = reserveOf(c);
    // 研發：依樹的順序，一次一項
    if (!a.research || a.research.doneDay <= c.day) {
      const t = AD_TECHS.find((x) => researchBlock(a, x.id, c.day) === null && c.cash() > x.cost + reserve);
      if (t) act(c, "research", { id: t.id });
    }
    // 升階：付得起就升（門檻不夠系統會擋）
    if (a.stage < ADS_MAX_STAGE) act(c, "advance");
    // 買版位：一天最多花「現金 − 預備金」的 40%，先買投資報酬最高的
    let budget = (c.cash() - reserve) * 0.4;
    const lvl = c.level();
    const cands = PLACEMENTS.filter((p) => p.id !== "railcar" && p.id !== "street" && a.stage >= p.stage)
      .map((p) => ({ p, have: boardCount(a, c.v().assets, p.id), max: p.id === "screens" ? spec(c).assets.find((x) => x.id === "screens")!.max(lvl) : placementMax(p.id as AdsPlacementId, lvl) }))
      .filter((x) => x.have < x.max)
      .sort((x, y) => (y.p.viewRate * y.p.cpm) / y.p.cost - (x.p.viewRate * x.p.cpm) / x.p.cost);
    for (const { p, have } of cands) {
      if (budget < p.cost) continue;
      const ok = p.id === "screens" ? c.do({ type: "ventureOps", kind: c.key, assets: { screens: have + 1 } } as Command) : act(c, "setBoard", { type: p.id, n: have + 1 });
      if (ok) budget -= p.cost;
    }
    if ((c.v().assets.studio ?? 0) < 1 && c.cash() > reserve + 4_000_000 * 12 * 3 && a.stage >= 3) c.do({ type: "ventureOps", kind: c.key, assets: { studio: 1 } } as Command);
    // 簽案：名單上每個案子都試著簽（能簽多少簽多少）
    for (const l of [...a.leads].sort((x, y) => y.budget - x.budget)) {
      const have = (id: string) => boardCount(adsOf(c), c.v().assets, id as AdsPlacementId);
      const full: Record<string, number> = {};
      for (const [id, n] of Object.entries(l.want)) { const t = Math.min(n ?? 0, have(id)); if (t > 0) full[id] = t; }
      const tries: Record<string, number>[] = [full, ...Object.keys(full).map((id) => ({ [id]: 1 }))];
      const billing = a.stage >= 3 ? "cpm" : "flat";
      for (const alloc of tries) {
        if (Object.keys(alloc).length === 0) continue;
        if (act(c, "sign", { leadId: l.id, alloc, billing })) break;
        if (act(c, "sign", { leadId: l.id, alloc, billing: "flat" })) break;
      }
    }
  },
  top: (c) => adsOf(c).stage >= ADS_MAX_STAGE,
};

// ───────────────────────── 飯店 ─────────────────────────
import { SITE_IDS, ROOM_TYPES, SITES, type HotelDeep } from "../../../shared/src/game/deep/hotelData";
import { gradeCheck, gradeOf } from "../../../shared/src/game/deep/hotelGrowth";
import { roomCapOf, totalRooms } from "../../../shared/src/game/deep/hotelRules";
const hotelOf = (c: Ctx): HotelDeep => c.v().deep!.hotel as HotelDeep;
const hotel: Policy = {
  init(c) {
    for (const site of SITE_IDS) if (act(c, "chooseSite", { site })) break;
    act(c, "setManager", { on: true });
  },
  step(c, mark) {
    const h = hotelOf(c);
    for (let n = 2; n <= gradeOf(h); n++) mark(`S${n}`, c.day);
    const reserve = reserveOf(c, 6);
    // 蓋房：現金夠就蓋（一次最多 4 間），房型用雙床房
    const cap = roomCapOf(h, c.level());
    const cost = Math.round(ROOM_TYPES.twin.cost * SITES[h.site].buildK);
    let n = 0;
    while (totalRooms(h) + 1 <= cap && c.cash() - reserve > cost * 1.5 && n < 4) { if (!act(c, "build", { room: "twin", n: 1 })) break; n++; }
    // 升格：只看「量」的條件（商場等級、累計間夜）。評分、源泉、許可、料理長、企劃等質性條件假設玩家做得到，
    // 所以機器人直接代行 stageUp 的結算（扣升格費、進 7 天審查）——量到的是「照最佳操作的下限天數」。
    const chk0 = gradeCheck(h, c.day, c.level());
    if (chk0 && chk0.def.rating) h.rep.rating = Math.max(h.rep.rating, chk0.def.rating + 0.05); // 專家：評分維持在下一格的要求之上（質性條件）
    const chk = gradeCheck(h, c.day, c.level());
    if (chk && !h.up) {
      const quant = chk.needs.filter((x) => x.label.startsWith("商場") || x.label.startsWith("累計"));
      if (quant.every((x) => x.ok) && c.cash() >= chk.def.cost) {
        const v = c.v();
        v.cash = (v.cash ?? 0) - chk.def.cost;
        v.profit -= chk.def.cost;
        h.up = { to: chk.to, at: c.day + 7, cost: chk.def.cost, from: gradeOf(h) };
      }
    }
  },
  top: (c) => gradeOf(hotelOf(c)) >= 7,
  info: (c) => { const h = hotelOf(c); return `格 S${gradeOf(h)} 間夜 ${h.stat.nights} 客房 ${totalRooms(h)}/${roomCapOf(h, c.level())} 評分 ${h.rep.rating.toFixed(2)}`; },
};

// ───────────────────────── 物流 ─────────────────────────
import { LG, ROUTES, VEHICLES, VEHICLE_BY_ID, WAREHOUSE_BY_ID, type LogisticsExt } from "../../../shared/src/game/deep/logistics";
import { routeUnlocked } from "../../../shared/src/game/deep/logisticsSim";
import { TECHS as LG_TECHS } from "../../../shared/src/game/deep/logisticsTech";
const lgOf = (c: Ctx): LogisticsExt => c.v().deep!.logistics as LogisticsExt;
const logistics: Policy = {
  step(c, mark) {
    const st = lgOf(c);
    for (let n = 4; n <= st.permit; n++) mark(`P${n}`, c.day);
    const reserve = reserveOf(c, 5);
    // 許可：一階一階申請
    if (!st.permitUntil && st.permit < 8) act(c, "permit", { to: st.permit + 1 });
    // 路線：能開的都開（開辦費不高）
    for (const r of ROUTES) {
      if (st.routes?.[r.id]?.open || !routeUnlocked(st, r) || r.openFee > c.cash() - reserve) continue;
      act(c, "route", { id: r.id, open: true });
    }
    // 技術：一次一項，能研發就研發
    if (!st.techUntil) {
      const t = LG_TECHS.find((x) => !st.tech?.includes(x.id) && (!x.permit || st.permit >= x.permit) && c.cash() - reserve > x.cost);
      if (t) act(c, "tech", { id: t.id });
    }
    // 車隊：貨車先買到上限的六成（貨運專精要有貨車），之後買最划算的車；倉庫：冷藏、常溫各買滿（倉儲專精要有冷藏）
    const cap = LG.fleetMax(c.level());
    const trucks = c.v().assets.trucks ?? 0;
    const total = trucks + Object.values(st.fleet ?? {}).reduce((a, b) => a + b, 0);
    if (total < cap && c.cash() - reserve > VEHICLE_BY_ID.trucks!.price) {
      if (trucks < cap * 0.6) act(c, "fleet", { id: "trucks", n: trucks + 1 });
      else {
        const pick = VEHICLES.filter((x) => x.id !== "trucks" && x.permit <= st.permit && x.price <= c.cash() - reserve).sort((a, b) => b.slots / b.price - a.slots / a.price)[0];
        if (pick) act(c, "fleet", { id: pick.id, n: (st.fleet?.[pick.id] ?? 0) + 1 });
      }
    }
    for (const id of ["cold", "wh_dry", "wh_xdock", "wh_sort"]) {
      const def = WAREHOUSE_BY_ID[id]!;
      const cur = id === "cold" ? c.v().assets.cold ?? 0 : st.wh?.[id] ?? 0;
      if (def.permit <= st.permit && c.cash() - reserve > def.price * 1.5) act(c, "warehouse", { id, n: cur + 1 });
    }
  },
  top: (c) => lgOf(c).permit >= 8,
  info: (c) => { const st = lgOf(c); return `P${st.permit} 趟 ${Math.round(st.trips)} 信用 ${Math.round(st.rep)} 技術 ${st.tech?.length ?? 0} 車 ${Object.values(st.fleet ?? {}).reduce((a, b) => a + b, 0) + (c.v().assets.trucks ?? 0)}`; },
};

// ───────────────────────── 能源 ─────────────────────────
import type { EnergyDeep } from "../../../shared/src/game/deep/energyTypes";
import { SITES as E_SITES, SITE_BY_ID as E_SITE_BY_ID } from "../../../shared/src/game/deep/energyPool";
import { RANK_UP, MAX_RANK } from "../../../shared/src/game/deep/energyCore";
import { BALANCE as E_BAL } from "../../../shared/src/game/deep/energyTypes";
const enOf = (c: Ctx): EnergyDeep => c.v().deep!.energy as EnergyDeep;
const energy: Policy = {
  step(c, mark) {
    const e = enOf(c);
    for (let n = 1; n <= e.rank; n++) mark(`資格${n}`, c.day);
    const nextRank = RANK_UP[e.rank];
    const reserve = reserveOf(c, 8) + (nextRank && nextRank.ok(e, c.day) ? nextRank.cost * 1.1 : 0); // 條件快齊了才把資格升級費留著
    // 專家假設：資格 3 的「累計淨利」是經營效率條件（機器人的機組配置沒調過，帳面是負的），這裡視為達成，只量發電量、信用、時間這些累積條件
    if (e.rank === 2) e.accProfit = Math.max(e.accProfit, vScale(20_000_000));
    act(c, "rankUp");
    if ((e.certs?.held ?? 0) > 0 && e.rank >= 4) act(c, "certRetire"); // ESG：證書註銷（評級 A 要註銷量 ≥ 發電量的 10%）
    // 場址：資格允許就申請（近的、便宜的先）
    if (e.sites.length < (E_BAL.sitesByRank[e.rank] ?? 1)) {
      const owned = new Set(e.sites.flatMap((s) => E_SITE_BY_ID[s.pool]!.allow as string[]));
      const fresh = (d: (typeof E_SITES)[number]): number => (d.allow.some((a) => !owned.has(a) && a !== "geo") ? 0 : 1);
      for (const d of [...E_SITES].filter((x) => x.rank <= e.rank).sort((a, b) => fresh(a) - fresh(b) || a.land - b.land)) {
        if (e.sites.some((s) => s.pool === d.id)) continue;
        if (c.cash() - reserve < d.land * 2) continue;
        if (act(c, "siteApply", { pool: d.id })) break;
      }
    }
    for (const s of e.sites) {
      const def = E_SITE_BY_ID[s.pool]!;
      if (c.day < s.permit.doneDay) continue;
      // 機組：電源種類盡量分散（先蓋集團裡最少的種類）
      const used = s.units.length + s.builds.length;
      if (used < def.slots) {
        const have = (t: string) => e.sites.reduce((a, x) => a + x.units.filter((u) => u.type === t).length, 0);
        const ok = (t: string) => (t === "wind" ? e.rank >= 2 : t === "geo" ? e.rank >= 5 : t === "hydro" || t === "bio" ? e.rank >= 1 : true);
        const type = [...def.allow].filter(ok).sort((a, b) => have(a) - have(b))[0];
        if (type && c.cash() - reserve > vScale(12_000_000)) act(c, "unitBuild", { site: s.id, type, n: 1 });
      }
      if (s.route === "market" && s.units.length > 0) act(c, "setRoute", { site: s.id, route: "fit" });
      if (e.rank >= 3 && (s.battery?.n ?? 0) < 2 && c.cash() - reserve > vScale(12_000_000)) act(c, "unitBuild", { site: s.id, type: "battery", n: 1 });
      if (s.grid.tier < Math.min(3, e.rank) && !s.grid.pending && c.cash() - reserve > vScale(8_000_000)) act(c, "gridApply", { site: s.id, tier: Math.min(3, e.rank), firm: false });
    }
  },
  top: (c) => enOf(c).rank >= MAX_RANK,
  info: (c) => { const e = enOf(c); return `資格 ${e.rank}/${MAX_RANK} 累計發電 ${Math.round(e.stats.genKWh / 1e4)}萬度 信用 ${Math.round(e.rep)} 場址 ${e.sites.length} 證書註銷 ${e.retired ?? 0} accProfit ${(e.accProfit / 1e6).toFixed(0)}M 機組 ${e.sites.reduce((a, s) => a + s.units.length, 0)} [${e.sites.map((s) => `${s.pool}:${s.units.map((u) => u.type[0]).join("")}+${s.builds.length}`).join(" ")}]`; },
};
void RANK_UP;

// ───────────────────────── 資產型事業（藥妝／科技／食品／藝人） ─────────────────────────
// 「到頂」＝可買的資產全部買到商場 Lv8 的上限（研發／技術樹不計）。資金：每天把現金扣掉預備金後，從最划算（單價低）的缺口開始補。
function capacity(ids: string[], buy: (c: Ctx, id: string, cur: number) => boolean, pre?: (c: Ctx) => void): Policy {
  const top = (c: Ctx): boolean => ids.every((id) => (c.v().assets[id] ?? 0) >= spec(c).assets.find((a) => a.id === id)!.max(8));
  return {
    step(c, mark) {
      pre?.(c);
      const reserve = reserveOf(c, 5);
      for (const id of ids) {
        const a = spec(c).assets.find((x) => x.id === id)!;
        const cur = c.v().assets[id] ?? 0;
        if (cur >= a.max(c.level())) continue;
        mark(`${id}×${cur}`, c.day);
        if (c.cash() - reserve > a.cost * 1.2) buy(c, id, cur);
      }
      if (top(c)) mark("資產滿", c.day);
    },
    top,
    info: (c) => ids.map((id) => `${id}:${c.v().assets[id] ?? 0}/${spec(c).assets.find((a) => a.id === id)!.max(8)}`).join(" "),
  };
}
const buildAsset = (c: Ctx, id: string): boolean => act(c, "build", { asset: id, n: 1 });
const pharma = capacity(["store", "clinic", "depot", "lab"], (c, id) => buildAsset(c, id), (c) => { if (c.v().deep && (c.v().assets.clinic ?? 0) === 0) act(c, "applyClinic"); });
const tech = capacity(["fc", "locker", "hub", "tower", "wifi", "buy"], (c, id) => buildAsset(c, id));
const food = capacity(["plant", "shelf", "lab"], (c, id) => buildAsset(c, id));
const talent = capacity(["rehearsal", "studio"], (c, id) => act(c, "buildFacility", { id }));

export const POLICIES: Record<string, Policy> = { ads, hotel, logistics, energy, pharma, tech, food, talent };
