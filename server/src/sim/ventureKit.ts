import { assetBuyCost } from "../../../shared/src/game/ventureKit";
import { distressRevenue,
  CONSUMPTION_STANDARD,
  EVENT_DAYS,
  GKIND_MAX_HIST,
  MIN_EVENT_COST,
  baseKind,
  deepOf,
  specOfKey,
  summarizeWeatherDay,
  taxPortion,
  type GCtx,
  estateRailLiftOf,
  ventureRevMult,
  siteVentureMult,
  hotelNearMult,
  estateHotelByPref,
  insView,
  railStationsByPref,
  railSummary,
  type GState,
  type MallState,
  type TimeInfo,
  type VentureSpec,
  choicesOf,
  issueById,
  issueCost,
  rollIssue,
  settleIssues,
} from "@coidle/shared";
import { SITES, type SiteId } from "../../../shared/src/game/deep/hotelData";
import { createRng, hash32 } from "./rng";
import { addLog } from "./state";
import { DEEP_SIM } from "./deep";
import { tendersDaily } from "./tender";
import { jointDaily } from "./tenderJoint";
import { commissionClientDaily, commissionProviderDaily } from "./commission";
import { jvDaily } from "./jv";
import { reviewDaily } from "./groupReview";
import { credit, pay, walletOf } from "./wallet";
import { railCardPartnersOf } from "./synergy";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const OWN_LOCATION = new Set(["logistics", "hotel", "energy", "rail", "estate", "food"]);
const stateOf = (s: MallState, kind: string): GState | undefined => (s.ventures as Record<string, GState | undefined> | undefined)?.[kind];

/** 開辦通用事業（扣開辦費，建立空的資產表）。條件檢查在 foundVenture 做過了 */
export function initGeneric(s: MallState, spec: VentureSpec, key: string, day: number, cost: number): void {
  s.ventures ??= {};
  const v: GState = { since: day, assets: {}, prices: {}, xp: {}, hist: [], profit: -cost };
  (s.ventures as Record<string, GState>)[key] = v;
  DEEP_SIM[spec.kind]?.init?.(s, v, key, day);
}

export interface VentureOpsCmd {
  kind: string;
  assets?: Record<string, number>;
  prices?: Record<string, number>;
  focus?: string;
}

/** 調整資產數量（買進或賣出）、報價、專攻。錢一次扣完；賣出只退一部分 */
export function ventureOps(s: MallState, cmd: VentureOpsCmd): Err {
  const spec = specOfKey(cmd.kind);
  const v = spec && stateOf(s, cmd.kind);
  if (!spec || !v) return "還沒有開辦這個事業";
  if (cmd.assets && Object.keys(cmd.assets).length > 0 && deepOf(spec.kind)?.lockLegacyAssets && v.deep?.[spec.kind]) return "這個事業的資產要在專屬畫面裡買賣";
  let cost = 0;
  let refund = 0;
  const next: Record<string, number> = { ...v.assets };
  for (const [id, raw] of Object.entries(cmd.assets ?? {})) {
    const a = spec.assets.find((x) => x.id === id);
    if (!a) return "沒有這種資產";
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) return `${a.name}的數量無效`;
    if (raw > a.max(s.level)) return `以現在的規模，${a.name}最多 ${a.max(s.level)} ${a.unit}`;
    const cur = v.assets[id] ?? 0;
    if (raw > cur) cost += assetBuyCost(a, cur, raw);
    else refund += (cur - raw) * a.cost * a.refund;
    next[id] = raw;
  }
  for (const [id, raw] of Object.entries(cmd.prices ?? {})) {
    if (!spec.prices.some((p) => p.id === id)) return "沒有這個報價";
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.7 || raw > 1.5) return "倍率要在 0.7–1.5 之間";
  }
  if (cmd.focus !== undefined && cmd.focus !== "none" && !spec.lines.some((l) => l.id === cmd.focus)) return "專攻無效";
  if (cost > 0 && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, refund - cost);
  if (cost > 0) s.today.fixed += cost;
  if (refund > 0) s.today.repairs = Math.max(0, s.today.repairs - refund); // 賣出的回收款沖掉當天費用，不當營收
  v.profit += refund - cost;
  v.assets = next;
  for (const [id, raw] of Object.entries(cmd.prices ?? {})) v.prices[id] = Math.round(raw * 100) / 100;
  if (cmd.focus !== undefined) {
    if (cmd.focus === "none") delete v.focus;
    else v.focus = cmd.focus;
  }
  return null;
}

function applyOption(s: MallState, spec: VentureSpec, v: GState, optionId: string, day: number, auto: boolean): Err {
  const ev = v.event && spec.events.find((e) => e.id === v.event!.id);
  const opt = ev?.options.find((o) => o.id === optionId);
  if (!ev || !opt) return "沒有這個選項";
  const dayCost = Math.max(v.last?.cost ?? 0, MIN_EVENT_COST);
  const cost = Math.round(opt.costDays * dayCost);
  if (cost > 0) {
    if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
    pay(s, v, cost);
    s.today.fixed += cost;
    v.profit -= cost;
  }
  let note = "";
  if (opt.risk) {
    const roll = createRng(hash32(hash32(s.seed ^ 0x6e47, day), opt.id.length * 977 + opt.id.charCodeAt(0) + (v.name?.length ?? 0) * 131 + v.since)).next();
    if (roll < opt.risk.p) {
      if (opt.risk.effect === "fine") {
        const fine = Math.round(opt.risk.value * dayCost);
        pay(s, v, fine);
        s.today.fixed += fine;
        v.profit -= fine;
        note = `，花了 ${money(fine)}`;
      } else {
        v.slump = { until: day + (opt.risk.days ?? 3), mult: opt.risk.value };
        note = opt.risk.effect === "boost" ? "，接下來幾天業績不錯" : "，接下來幾天業績受影響";
      }
    }
  }
  delete v.event;
  addLog(s, "info", `${ev.icon} ${spec.name}：${ev.title}→${opt.label}${auto ? "（沒人處理，自動採預設）" : ""}${note}。`);
  return null;
}

export function resolveVentureEvent(s: MallState, kind: string, optionId: string, day: number): Err {
  const spec = specOfKey(kind);
  const v = spec && stateOf(s, kind);
  if (!spec || !v) return "還沒有開辦這個事業";
  if (!v.event) return "現在沒有待處理的事";
  return applyOption(s, spec, v, String(optionId), day, false);
}

/** 深度事業的專屬動作：action 要登記在 shared 的 DEEP 模組，實際處理交給 sim/deep/<kind>.ts */
export function ventureAct(s: MallState, cmd: { kind: string; action: string; args?: Record<string, unknown> }, day: number): Err {
  // 現場狀況：所有事業（含人力派遣）共用；賽馬有自己的開賽日版本
  if (cmd.action === "issue" && baseKind(cmd.kind) !== "keiba") return resolveIssue(s, cmd.kind, cmd.args ?? {});
  const spec = specOfKey(cmd.kind);
  const v = spec && stateOf(s, cmd.kind);
  if (!spec || !v) return "還沒有開辦這個事業";
  const mod = deepOf(baseKind(cmd.kind));
  if (!mod || !Object.hasOwn(mod.actions, String(cmd.action))) return "沒有這個動作";
  const args = cmd.args && typeof cmd.args === "object" && !Array.isArray(cmd.args) ? cmd.args : {};
  const handler = DEEP_SIM[baseKind(cmd.kind)]?.act;
  if (!handler) return "這個事業還不能做這個動作";
  return handler(s, v, cmd.kind, String(cmd.action), args, day);
}

function resolveIssue(s: MallState, key: string, args: Record<string, unknown>): Err {
  const ventures = (s.ventures ?? {}) as Record<string, GState | undefined>;
  const v = Object.hasOwn(ventures, key) ? ventures[key] : undefined;
  if (!v) return "還沒有開辦這個事業";
  const x = v.issues?.find((i) => i.id === args.id);
  const def = x && issueById(baseKind(key), x.id);
  if (!x || !def) return "這件事已經過去了";
  const i = Number(args.option);
  const choice = choicesOf(def)[i];
  if (!choice) return "沒有這個辦法";
  const cost = issueCost(v, def, i);
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  v.issues = v.issues!.filter((q) => q !== x);
  v.handled = { day: x.day, rate: (v.handled?.day === x.day ? v.handled.rate : 0) + def.penalty * choice.keep };
  return null;
}

/** 每日結算（日報之前）：營收與成本進同一套每日帳，事件出現與逾時處理，專精度累積 */
export function genericVenturesDaily(s: MallState, time: TimeInfo): void {
  if (!s.ventures) return;
  const day = time.day;
  jointDaily(s, day); // 共同企業體標案開標（簽約的合約隔天起履約）
  commissionClientDaily(s, day); // 事業間委託：發包方每日付款
  for (const key of Object.keys(s.ventures)) {
    const spec = specOfKey(key);
    const v = spec && stateOf(s, key);
    if (!spec || !v) continue;
    if (v.event && v.event.deadline <= day) {
      const ev = spec.events.find((e) => e.id === v.event!.id);
      if (ev) applyOption(s, spec, v, ev.defaultOption, day, true);
      else delete v.event;
    }
    if (v.slump && v.slump.until <= day) delete v.slump;
    const c: GCtx = { day, shops: s.shops.length, level: s.level, groups: s.today.groups, weather: summarizeWeatherDay(s.today.wx, s.today.temp) };
    if (spec.kind === "estate" || spec.kind === "hotel") c.railStations = railStationsByPref(s.ventures as Record<string, GState | undefined>); // 站前連動：同集團私鐵的車站
    if (spec.kind === "pharma") {
      const all = Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>);
      c.coldChain = all.some(([k, x]) => k.split("#")[0] === "logistics" && (x?.assets.cold ?? 0) > 0);
      c.medIns = all.some(([k, x]) => k.split("#")[0] === "finance" && !!x && insView(x).open);
    }
    if (spec.kind === "hotel") {
      const all = Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>);
      const has = (kind: string, ok: (x: GState) => boolean = () => true): boolean => all.some(([k, x]) => k.split("#")[0] === kind && !!x && ok(x));
      c.hotelSyn = {
        travel: s.shops.some((x) => x.category === "travel_agency"),
        cold: has("logistics", (x) => (x.assets.cold ?? 0) > 0),
        power: has("energy"),
        ads: has("ads", (x) => (x.assets.screens ?? 0) > 0),
        staffing: has("staffing"),
      };
    }
    if (spec.kind === "hotel") c.hotelEstate = estateHotelByPref(s.ventures as Record<string, GState | undefined>);
    if (spec.kind === "talent") c.merchShops = s.shops.filter((x) => x.category === "claw" || x.category === "anime_goods").length; // 周邊聯名：商場的夾娃娃機與動漫周邊店
    if (spec.kind === "ads" || spec.kind === "rail") {
      const rs = railSummary(s.ventures as Record<string, GState | undefined>); // 協同：廣告看私鐵載客（車廂看板）、私鐵看有套票的飯店
      c.railRiders = rs.riders;
      c.railPkgHotels = rs.pkgHotels;
      if (spec.kind === "rail") {
        c.railEstateLift = estateRailLiftOf(s.ventures as Record<string, GState | undefined>); // 反向連動：不動產大樓帶來的通勤客
        c.railCardPartners = railCardPartnersOf(s); // 交通卡點數互通：同集團開了互通的金融點數卡／科技支付
      }
    }
    const raw = spec.day(v, c);
    const base = DEEP_SIM[spec.kind]?.daily?.(s, v, key, c, raw) ?? raw;
    const hotelDest = spec.kind === "hotel" ? SITES[(v.deep?.hotel as { site?: SiteId } | undefined)?.site as SiteId]?.pref : undefined;
    // 集團本部：有自己據點的事業（旅館、能源、私鐵、不動產、外食）不套總部位置的係數
    const site = s.hq && OWN_LOCATION.has(spec.kind) ? undefined : s.site;
    if (v.promo && v.promo.until <= day) delete v.promo;
    const mult = (v.promo?.mult ?? 1) * (v.slump?.mult ?? 1) * ventureRevMult(spec.kind) * distressRevenue(v, day) * siteVentureMult(spec.kind, site, time.month) * (hotelDest ? hotelNearMult(site, hotelDest) : 1); // 所在站連動（7.5h；沒位置＝1）
    const r1 = mult === 1 ? base : { ...base, revenue: Math.round(base.revenue * mult) };
    // 沒處理的現場狀況扣營收（賽馬在 keibaSim 裡自己算）
    const lost = spec.kind === "keiba" ? 0 : settleIssues(spec.kind, v, day, r1.revenue);
    const r0 = lost ? { ...r1, revenue: r1.revenue - lost } : r1;
    const r = commissionProviderDaily(v, day, tendersDaily(s, key, v, day, r0)); // 政府標案：到期、開標、履約收支併進當天的帳；事業間委託：收款與履約成本
    const noncash = Math.max(0, Math.min(r.cost, r.noncash ?? 0)); // 折舊：算費用、不動現金
    credit(s, v, r.revenue - r.cost + noncash); // 分配制：進事業自己的現金；舊事業進商場現金
    s.today.revenue += r.revenue;
    s.totalRevenue += r.revenue;
    s.today.fixed += r.cost;
    s.today.outTax += taxPortion(r.revenue, CONSUMPTION_STANDARD);
    v.profit += r.revenue - r.cost;
    reviewDaily(s, v, key, day, r.revenue - r.cost); // 集團層：到期的業績考核
    jvDaily(s, v, day); // 合資：到期的利潤分配（事業現金先扣，伺服器再寄給夥伴）
    v.last = r;
    v.hist.push(r);
    if (v.hist.length > GKIND_MAX_HIST) v.hist.splice(0, v.hist.length - GKIND_MAX_HIST);
    if (spec.kind !== "keiba") rollIssue(key, v, day, s.seed);
    const active = spec.activeLines(v);
    for (const line of active) v.xp[line] = (v.xp[line] ?? 0) + (v.focus === line ? 1.5 : 1);
    if (!v.event && active.length > 0) {
      const h = hash32(s.seed ^ (0x3c71 + key.length * 7919 + key.charCodeAt(0) + (key.charCodeAt(key.length - 1) << 4)), day);
      if (h % 100 < spec.eventPct) {
        const eligible = spec.events.filter((e) => !e.when || e.when(c, v));
        if (eligible.length > 0) {
          const ev = eligible[hash32(h, 17) % eligible.length]!;
          v.event = { id: ev.id, deadline: day + EVENT_DAYS };
          addLog(s, "info", `${ev.icon} ${spec.name}：${ev.title}。${EVENT_DAYS} 天內處理，沒處理就採預設。`);
        }
      }
    }
  }
}
