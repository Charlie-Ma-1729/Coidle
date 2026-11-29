// ads 的深度模擬（server 端，第一期：合約與版位）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「ads」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫（整個換掉當天的營收與成本）；act 處理 ventureAct 指令。
// 全部決定性：亂數只用 hash32／createRng（種子＋日＋鍵），候選案與合約都依 id 排序後處理，所以追趕與逐日推進結果一致。
import {
  COUNTER_STEPS,
  LOW_SAT,
  LOW_SAT_DAYS,
  adEconomy,
  calendarDay,
  lineMult,
  multiLineFee,
  priceFactor,
  priceOf,
  worldEntity,
  type GCtx,
  type GDay,
  type GState,
  type MallState,
} from "@coidle/shared";
import {
  AD_ORDER_DAYS,
  ADS_TUNE,
  ADVERTISERS,
  COUNTER_MIN_STAGE,
  CPM_MIN_STAGE,
  OBJECTIVE_PLACEMENTS,
  PLACEMENTS,
  PLACEMENT_BY_ID,
  allocTotal,
  boardCount,
  boardImpressions,
  emptyAds,
  isImageObjective,
  isPlacementId,
  placementMax,
  rateOf,
  saturation,
  stageOf,
  totalNoise,
  weatherMult,
  type AdContract,
  type AdLead,
  type AdObjective,
  type AdsDeep,
  type AdsPlacement,
  type AdsPlacementId,
} from "../../../../shared/src/game/deep/adsData";
import { createRng, hash32 } from "../rng";
import { credit, pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const r = (n: number): number => Math.round(n);
const ADS_SALT = 0xad5001;
/** 全服共用的世界種子：同一天所有商場的產業景氣一致 */
export const WORLD_SEED = 0x5eed2030;

export const adsOf = (v: GState): AdsDeep | undefined => v.deep?.ads as AdsDeep | undefined;

// ───────── 公式（純函式，掃描腳本與測試也用） ─────────
const strHash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
};
const unit = (h: number): number => (h >>> 0) / 4294967296;

/** 每個產業一條 28 天為主的平滑景氣序列（0.8–1.2），全服同日同景氣 */
export function industryCycle(industry: string, day: number): number {
  const h = strHash(industry);
  const p1 = unit(hash32(WORLD_SEED, h));
  const p2 = unit(hash32(WORLD_SEED ^ 0x77, h));
  const wk = unit(hash32(hash32(WORLD_SEED ^ 0x1234, h), Math.floor(day / 7))) - 0.5;
  const v = 1 + 0.1 * Math.cos(2 * Math.PI * (day / 28 + p1)) + 0.05 * Math.cos(2 * Math.PI * (day / 11 + p2)) + 0.08 * wk;
  return Math.min(1.2, Math.max(0.8, v));
}

const peopleOf = (groups: number): number => groups * ADS_TUNE.peoplePerGroup;
const passersOf = (shops: number): number => ADS_TUNE.passerBase + ADS_TUNE.passerPerShop * shops;

/** 這份合約每天預期的曝光與該算的價（簽約時鎖定）。rateMul 是各版位刊例倍率 × 報價倍率的曝光加權平均 */
export function quoteAlloc(a: AdsDeep, v: GState, alloc: Partial<Record<AdsPlacementId, number>>, groups: number, passers: number, image: boolean, counterMult: number, satPrev: number): { expected: number; flat: number; cpm: number; rateAvg: number } {
  let imps = 0;
  let money1000 = 0;
  let rateWeighted = 0;
  const line = priceOf(v, image ? "premium" : "rate");
  for (const p of PLACEMENTS) {
    const n = alloc[p.id] ?? 0;
    if (n <= 0) continue;
    const imp = n * boardImpressions(p, groups, passers);
    const rate = rateOf(a, p.id) * line;
    imps += imp;
    money1000 += imp * p.cpm * ADS_TUNE.cpmScale * rate;
    rateWeighted += imp * rate;
  }
  const cpm = imps > 0 ? (money1000 / imps) * counterMult : 0;
  return { expected: imps, flat: (money1000 / 1000) * counterMult * satPrev, cpm, rateAvg: imps > 0 ? rateWeighted / imps : 1 };
}

const occupied = (c: AdContract, day: number): boolean => c.startDay <= day && day < c.endDay;

/** 區間內每種版位最多同時被占幾面（含排隊中的合約）；用來檢查簽約與續約排不排得下 */
function peakUse(a: AdsDeep, id: AdsPlacementId, from: number, to: number, ignore?: string): number {
  let peak = 0;
  for (let d = from; d < to; d++) {
    let use = 0;
    for (const c of a.contracts) if (c.id !== ignore && occupied(c, d)) use += c.alloc[id] ?? 0;
    if (use > peak) peak = use;
  }
  return peak;
}

// ───────── 每日 ─────────
function leadWeights(a: AdsDeep, v: GState, day: number, level: number, personas: Record<string, number>, taken: Set<string>): number[] {
  const econ = adEconomy(day);
  const month = calendarDay(day).m;
  const total = Object.values(personas).reduce((t, n) => t + n, 0) || 1;
  const studio = v.assets.studio ?? 0;
  return ADVERTISERS.map((ad) => {
    if (taken.has(ad.entity)) return 0;
    if (ad.tier === "national" && a.rep < 40) return 0;
    if (!ad.objectives.some((o) => !isImageObjective(o) || studio > 0)) return 0;
    const share = ad.aud.reduce((t, p) => t + (personas[p] ?? 0), 0) / total;
    const fit = Math.min(1.5, Math.max(0.5, share / (ad.aud.length / 6)));
    const mid = (ad.budget[0] + ad.budget[1]) / 2;
    return Math.sqrt(mid / 60_000) * Math.pow(econ, ad.econSens * 2) * (ad.months?.[month] ?? 1) * industryCycle(ad.industry, day) * fit * (level >= 6 || ad.tier !== "national" ? 1 : 0.5);
  });
}

function makeLead(a: AdsDeep, v: GState, ad: (typeof ADVERTISERS)[number], day: number, groups: number, passers: number, rng: ReturnType<typeof createRng>): AdLead {
  const studio = v.assets.studio ?? 0;
  const objs = ad.objectives.filter((o) => !isImageObjective(o) || studio > 0);
  const objective: AdObjective = objs[rng.int(0, objs.length - 1)]!;
  const econ = adEconomy(day) * industryCycle(ad.industry, day);
  const budget = r((ad.budget[0] + rng.next() * (ad.budget[1] - ad.budget[0])) * Math.min(1.3, Math.max(0.7, Math.pow(econ, ad.econSens * 2)))) ;
  // 想要的版位：依目的權重（和廣告主偏好）抽 1–3 種，面數依預算與單面日費估
  const weights = PLACEMENTS.filter((p) => p.stage <= a.stage).map((p) => (OBJECTIVE_PLACEMENTS[objective][p.id] ?? 0.3) * (ad.likes?.includes(p.id) ? 2 : 1));
  const pool = PLACEMENTS.filter((p) => p.stage <= a.stage);
  const picks: AdsPlacement[] = [];
  const kinds = rng.int(1, 3);
  const w = [...weights];
  for (let i = 0; i < kinds; i++) {
    const idx = rng.weighted(w);
    if (idx < 0) break;
    picks.push(pool[idx]!);
    w[idx] = 0;
  }
  const want: AdLead["want"] = {};
  const perKind = budget / Math.max(1, picks.length);
  for (const p of picks) {
    const fee = (boardImpressions(p, groups, passers) / 1000) * p.cpm * ADS_TUNE.cpmScale;
    want[p.id] = Math.max(1, Math.min(6, Math.round(perKind / Math.max(1, fee))));
  }
  const termDays = AD_ORDER_DAYS[rng.int(0, AD_ORDER_DAYS.length - 1)]!;
  return { id: `L${a.nextId++}`, advertiser: ad.entity, objective, budget, termDays, want, eagerness: Math.round((0.3 + 0.7 * rng.next()) * 100) / 100, expireDay: day + ADS_TUNE.leadDays };
}

function closeContract(a: AdsDeep, c: AdContract, day: number, why: string): void {
  a.contracts = a.contracts.filter((x) => x.id !== c.id);
  a.closed.push({ id: c.id, advertiser: c.advertiser, endDay: day, sat: Math.round(c.sat), paid: Math.round(c.paid), why });
  if (a.closed.length > 20) a.closed.splice(0, a.closed.length - 20);
}
const note = (a: AdsDeep, day: number, text: string): void => {
  a.log.push({ day, text });
  if (a.log.length > 30) a.log.splice(0, a.log.length - 30);
};
const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity;

function dailyDeep(s: MallState, v: GState, key: string, c: GCtx, a: AdsDeep): GDay {
  const day = c.day;
  const rain = c.weather?.hours.rain ?? 0;
  const storm = c.weather?.hours.storm ?? 0;
  const groups = c.groups;
  const visitors = peopleOf(groups);
  const passers = passersOf(c.shops);
  const econ = adEconomy(day);
  a.stage = Math.max(a.stage, stageOf(a.score, c.level));

  // 1. 在檔合約的曝光（依 id 排序；版位被賣掉時依比例縮水）
  const active = a.contracts.filter((x) => occupied(x, day)).sort((p, q) => (p.id < q.id ? -1 : 1));
  const use: Partial<Record<AdsPlacementId, number>> = {};
  for (const x of active) for (const p of PLACEMENTS) use[p.id] = (use[p.id] ?? 0) + (x.alloc[p.id] ?? 0);
  const scale = (id: AdsPlacementId): number => {
    const u = use[id] ?? 0;
    return u <= 0 ? 1 : Math.min(1, boardCount(a, v.assets, id) / u);
  };
  const impOf = new Map<string, number>();
  let totalImps = 0;
  let boardsUsed = 0;
  let imageBoards = 0;
  for (const x of active) {
    let imp = 0;
    for (const p of PLACEMENTS) {
      const n = (x.alloc[p.id] ?? 0) * scale(p.id);
      if (n <= 0) continue;
      imp += n * boardImpressions(p, groups, passers) * weatherMult(p, rain, storm);
      boardsUsed += n;
      if (isImageObjective(x.objective)) imageBoards += n;
    }
    impOf.set(x.id, imp);
    totalImps += imp;
  }
  const satf = saturation(totalImps, visitors);

  // 2. 結算每份合約
  const lines = new Set<string>();
  let retailGross = 0;
  let imageGross = 0;
  let guaranteedTotal = 0;
  for (const x of active) {
    const imp = impOf.get(x.id) ?? 0;
    let rev: number;
    if (x.billing === "cpm") {
      rev = (Math.min(imp, x.guaranteed * ADS_TUNE.guaranteeCap) / 1000) * x.cpm * satf;
      x.owed = Math.max(0, x.owed + Math.max(0, x.guaranteed - imp) - Math.max(0, imp - x.guaranteed));
      guaranteedTotal += x.guaranteed;
    } else {
      rev = x.fee;
    }
    rev = Math.min(rev, x.cap);
    x.delivered += imp;
    const image = isImageObjective(x.objective);
    lines.add(image ? "premium" : "retail");
    if (image) imageGross += rev;
    else retailGross += rev;
    // 滿意度：交付率、價格感、曝光飽和
    const perf = x.expected > 0 ? imp / x.expected : 1;
    const target = Math.min(100, Math.max(0, 75 + (Math.min(perf, 1.1) - 1) * 80 - (1 - satf) * 40 - Math.max(0, (x.counter ?? 1) - 1.2) * 60));
    x.sat += (target - x.sat) * 0.25;
    x.lowDays = x.sat < LOW_SAT ? x.lowDays + 1 : 0;
    x.paid += rev;
  }
  const activeLines = [...lines];
  const lm = (line: string): number => lineMult(v, line, activeLines);
  const gross = retailGross * lm("retail") + imageGross * lm("premium");

  // 3. 嫌吵、成本
  const noise = totalNoise(a, v.assets);
  const opCost = PLACEMENTS.reduce((t, p) => t + boardCount(a, v.assets, p.id) * ADS_TUNE.opCost * p.opMult, 0);
  const cost = opCost + (v.assets.studio ?? 0) * ADS_TUNE.studioCost + multiLineFee(activeLines, gross);

  // 4. 媒體分、口碑、狀態
  a.imps += totalImps;
  a.score += totalImps / ADS_TUNE.scorePerImps;
  a.clutter = Math.round(noise * 10) / 10;
  a.sat = Math.round(satf * 100) / 100;
  a.vis = visitors;
  a.pass = passers;

  // 5. 結案、撤檔、欠量補償（依 id 排序）
  for (const x of [...a.contracts].sort((p, q) => (p.id < q.id ? -1 : 1))) {
    if (x.lowDays >= LOW_SAT_DAYS) {
      a.rep = Math.max(0, a.rep - 2);
      closeContract(a, x, day, "客戶不滿，撤檔");
      note(a, day, `${nameOf(x.advertiser)} 連續不滿意，撤掉了檔期（口碑 −2）。`);
      continue;
    }
    if (day + 1 >= x.endDay && occupied(x, day)) {
      let why = "到期結案";
      if (x.billing === "cpm" && x.guaranteed > 0 && x.owed > x.guaranteed * x.term * ADS_TUNE.owedLimit) {
        const comp = Math.round((x.owed / 1000) * x.cpm * 0.5);
        pay(s, v, comp);
        s.today.fixed += comp;
        v.profit -= comp;
        x.sat = Math.max(0, x.sat - 15);
        why = `曝光欠量，賠償 ${money(comp)}`;
        note(a, day, `${nameOf(x.advertiser)} 曝光沒達保證，賠償 ${money(comp)}。`);
      }
      if (x.sat >= 70) {
        a.score += 10;
        a.rep = Math.min(100, a.rep + 0.8);
      } else if (x.sat < 50) a.rep = Math.max(0, a.rep - 0.5);
      closeContract(a, x, day, why);
    }
  }

  // 6. 過期候選案、新候選案
  a.leads = a.leads.filter((l) => l.expireDay > day);
  const rng = createRng(hash32(hash32(s.seed ^ ADS_SALT, day), strHash(key)));
  const lambda = 0.7 + 0.15 * a.stage + a.rep / 100;
  const n = rng.poisson(lambda);
  const taken = new Set([...a.leads.map((l) => l.advertiser), ...a.contracts.map((x) => x.advertiser)]);
  for (let i = 0; i < n && a.leads.length < ADS_TUNE.leadMax; i++) {
    const idx = rng.weighted(leadWeights(a, v, day, c.level, s.today.groupsByPersona as Record<string, number>, taken));
    if (idx < 0) break;
    const ad = ADVERTISERS[idx]!;
    a.leads.push(makeLead(a, v, ad, day, groups, passers, rng));
    taken.add(ad.entity);
  }

  return {
    day,
    revenue: r(gross),
    cost: r(cost),
    m: { slots: a.leads.length, filled: Math.round(boardsUsed * 10) / 10, econ: Math.round(econ * 100) / 100, premiumFilled: Math.round(imageBoards * 10) / 10, imp: r(totalImps), guar: r(guaranteedTotal), satf: a.sat, noise: a.clutter },
  };
}

const sanitizeAlloc = (raw: unknown): Partial<Record<AdsPlacementId, number>> | string => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "沒有指定版位";
  const out: Partial<Record<AdsPlacementId, number>> = {};
  for (const [k, n] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPlacementId(k)) return "沒有這種版位";
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return "面數無效";
    if (n > 0) out[k] = n;
  }
  return allocTotal(out) > 0 ? out : "沒有指定版位";
};

/** 沒有深度狀態的舊事業：daily 回傳規格原來的算法（熱更新，不強制升級） */
export const adsSim: DeepSim = {
  init: (_s, v, _key, day) => {
    v.deep ??= {};
    v.deep.ads = emptyAds(day);
  },
  daily: (s, v, key, c, base) => {
    const a = adsOf(v);
    return a ? dailyDeep(s, v, key, c, a) : base;
  },
  act: (s, v, _key, action, args, day) => {
    if (action === "upgrade") {
      if (adsOf(v)) return "已經是媒體網了";
      v.deep ??= {};
      v.deep.ads = emptyAds(day);
      return null;
    }
    const a = adsOf(v);
    if (!a) return "先升級成媒體網";
    const lead = (): AdLead | undefined => a.leads.find((l) => l.id === String(args.leadId));
    const contract = (): AdContract | undefined => a.contracts.find((x) => x.id === String(args.contractId));
    switch (action) {
      case "setBoard": {
        const id = String(args.type);
        if (!isPlacementId(id) || id === "screens") return "這種版位請在資產列買賣";
        const p = PLACEMENT_BY_ID[id]!;
        const n = args.n;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return "面數無效";
        const cur = a.boards[id] ?? 0;
        if (n > placementMax(id, s.level)) return `以現在的規模，${p.name}最多 ${placementMax(id, s.level)} 面`;
        if (n > cur && a.stage < p.stage) return `${p.name}要媒體網第 ${p.stage} 階才開放`;
        if (n < cur) {
          const peak = peakUse(a, id, day, day + 60);
          if (peak > n) return `${p.name}還有合約占用 ${peak} 面，先處理合約`;
        }
        const cost = (n - cur) * p.cost;
        if (cost > 0 && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
        const refund = n < cur ? (cur - n) * p.cost * 0.32 : 0;
        if (cost > 0) {
          pay(s, v, cost);
          s.today.fixed += cost;
          v.profit -= cost;
        }
        if (refund > 0) {
          credit(s, v, refund);
          s.today.repairs = Math.max(0, s.today.repairs - refund);
          v.profit += refund;
        }
        a.boards[id] = n;
        return null;
      }
      case "rate": {
        const id = String(args.type);
        const m = args.mult;
        if (!isPlacementId(id)) return "沒有這種版位";
        if (typeof m !== "number" || !Number.isFinite(m) || m < 0.7 || m > 1.5) return "倍率要在 0.7–1.5 之間";
        a.rate[id] = Math.round(m * 100) / 100;
        return null;
      }
      case "decline": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        a.leads = a.leads.filter((x) => x.id !== l.id);
        return null;
      }
      case "counter": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        if (a.stage < COUNTER_MIN_STAGE) return `媒體網第 ${COUNTER_MIN_STAGE} 階才能還價`;
        if (l.countered) return "每案只能還價一次";
        const step = Number(args.step);
        const si = (COUNTER_STEPS as readonly number[]).indexOf(step);
        if (si < 0) return "還價幅度無效";
        const econ = adEconomy(day);
        const p = Math.max(0.02, Math.min(0.95, l.eagerness * 1.1 - 0.2 * (si + 1)) * (econ >= 1 ? 1 : 0.8));
        const roll = unit(hash32(hash32(s.seed ^ (ADS_SALT + 1), day), strHash(l.id)));
        l.countered = true;
        if (roll < p) {
          l.cpmMult = step;
          note(a, day, `${nameOf(l.advertiser)} 接受了 +${Math.round((step - 1) * 100)}% 的價碼。`);
        } else {
          a.leads = a.leads.filter((x) => x.id !== l.id);
          note(a, day, `${nameOf(l.advertiser)} 不接受還價，案子沒了。`);
        }
        return null;
      }
      case "sign": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        const alloc = sanitizeAlloc(args.alloc);
        if (typeof alloc === "string") return alloc;
        const billing = args.billing === "cpm" ? "cpm" : "flat";
        if (billing === "cpm" && a.stage < CPM_MIN_STAGE) return `媒體網第 ${CPM_MIN_STAGE} 階才有曝光保證合約`;
        const wantTotal = allocTotal(l.want);
        if (allocTotal(alloc) > wantTotal) return `這個廣告主最多要 ${wantTotal} 面`;
        const start = day + 1;
        const end = start + l.termDays;
        for (const [id, n] of Object.entries(alloc) as [AdsPlacementId, number][]) {
          if (boardCount(a, v.assets, id) < n) return `${PLACEMENT_BY_ID[id]!.name}不夠（有 ${boardCount(a, v.assets, id)} 面）`;
          if (peakUse(a, id, start, end) + n > boardCount(a, v.assets, id)) return `${PLACEMENT_BY_ID[id]!.name}在那段期間排不下`;
        }
        const groups = Math.max(1, Math.round((a.vis ?? s.shops.length * 60 * ADS_TUNE.peoplePerGroup) / ADS_TUNE.peoplePerGroup));
        const passers = a.pass ?? passersOf(s.shops.length);
        const image = isImageObjective(l.objective);
        const mult = l.cpmMult ?? 1;
        const q = quoteAlloc(a, v, alloc, groups, passers, image, mult, a.sat ?? 1);
        const cap = Math.round(l.budget * priceFactor(q.rateAvg) * mult);
        const fee = Math.min(Math.round(q.flat), cap);
        const id = `C${a.nextId++}`;
        a.contracts.push({
          id,
          advertiser: l.advertiser,
          objective: l.objective,
          startDay: start,
          endDay: end,
          alloc,
          billing,
          fee: billing === "cpm" ? 0 : fee,
          cpm: billing === "cpm" ? Math.round(q.cpm * ADS_TUNE.cpmPremium) : Math.round(q.cpm),
          guaranteed: billing === "cpm" ? Math.round(q.expected * ADS_TUNE.guaranteeShare) : 0,
          cap: billing === "cpm" ? Math.round(cap * ADS_TUNE.cpmPremium) : cap,
          expected: Math.round(q.expected),
          term: l.termDays,
          counter: l.cpmMult,
          delivered: 0,
          owed: 0,
          paid: 0,
          sat: 60,
          lowDays: 0,
        });
        a.leads = a.leads.filter((x) => x.id !== l.id);
        note(a, day, `和 ${nameOf(l.advertiser)} 簽下 ${l.termDays} 天檔期（${billing === "cpm" ? "曝光保證" : "固定檔費"}）。`);
        return null;
      }
      case "renew": {
        const x = contract();
        if (!x) return "沒有這份合約";
        if (x.renewed) return "這份合約已經處理過續約";
        if (day < x.endDay - 3 || day >= x.endDay) return "快到期（最後 3 天）才能談續約";
        const mode = String(args.mode ?? "renew");
        if (mode === "release") {
          x.renewed = true;
          return null;
        }
        if (mode !== "renew" && mode !== "raise") return "續約方式無效";
        if (mode === "raise" && x.sat < 65) {
          x.renewed = true;
          note(a, day, `${nameOf(x.advertiser)} 不滿意要加價，不續約了。`);
          return null;
        }
        for (const [id, n] of Object.entries(x.alloc) as [AdsPlacementId, number][]) {
          if (peakUse(a, id, x.endDay, x.endDay + x.term, x.id) + n > boardCount(a, v.assets, id)) return `${PLACEMENT_BY_ID[id]!.name}在續約期間排不下`;
        }
        const up = mode === "raise" ? 1.1 : 1;
        x.endDay += x.term;
        x.fee = Math.round(x.fee * up);
        x.cpm = Math.round(x.cpm * up);
        x.cap = Math.round(x.cap * up);
        x.renewed = true;
        a.rep = Math.min(100, a.rep + 0.2);
        note(a, day, `${nameOf(x.advertiser)} 續約 ${x.term} 天${mode === "raise" ? "（加價 10%）" : ""}。`);
        return null;
      }
      case "terminate": {
        const x = contract();
        if (!x) return "沒有這份合約";
        const from = Math.max(day + 1, x.startDay);
        const remaining = Math.max(0, x.endDay - from);
        const daily = x.billing === "cpm" ? (x.guaranteed / 1000) * x.cpm : x.fee;
        const penalty = Math.round(remaining * daily * ADS_TUNE.terminatePenalty);
        if (walletOf(s, v) < penalty) return `資金不足（違約金 ${money(penalty)}）`;
        if (penalty > 0) {
          pay(s, v, penalty);
          s.today.fixed += penalty;
          v.profit -= penalty;
        }
        a.rep = Math.max(0, a.rep - 2);
        closeContract(a, x, day, `撤檔，違約金 ${money(penalty)}`);
        note(a, day, `撤掉 ${nameOf(x.advertiser)} 的檔期，付違約金 ${money(penalty)}（口碑 −2）。`);
        return null;
      }
    }
    return "沒有這個動作";
  },
};
