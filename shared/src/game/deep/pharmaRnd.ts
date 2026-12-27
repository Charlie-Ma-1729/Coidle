// pharma 7.2b：製藥研發管線、上市產品（專利與學名藥、醫療器材）、召回、與商場健康／美容店的連動（自家供貨、治験協力）。
// 純資料與純函式：pharmaDay 每日呼叫 rndDay（營收、成本、召回），伺服器動作呼叫 startProject／gateProject 等。設計見 docs/venture-pharma.md。
// 研發失敗＝已投入全沉沒；期望值刻意只比成本略高、變異極大——全壓研發不是穩賺，要靠藥妝零售與診所墊底、靠商場店面降低成本。
import { vScale } from "../economy";

export type TopicKind = "drug" | "device";
export type TopicTier = "safe" | "mid" | "moon" | "device";
/** 銷售受哪個訊號影響：flu＝流感指數、pollen＝花粉指數、flat＝不受影響 */
export type TopicSig = "flu" | "pollen" | "flat";

export interface Topic {
  id: string;
  name: string;
  kind: TopicKind;
  tier: TopicTier;
  /** 一句話介紹（虛構，不用真實藥名或企業名） */
  blurb: string;
  sig: TopicSig;
  /** 各階段成功率：藥＝[一期, 二期, 三期, 上市審查]；器材＝[認證] */
  p: number[];
  /** 總研發成本（基準，未乘 vScale）與各階段占比 */
  cost: number;
  /** 專利期間內滿銷時的日營收（基準，未乘 vScale） */
  peak: number;
}

const DRUG_SHARE = [0.12, 0.25, 0.5, 0.13];
const DEVICE_SHARE = [1];
/** 各階段基準天數（藥：一期、二期、三期、審查；器材：認證） */
export const DRUG_DAYS = [90, 150, 210, 90];
export const DEVICE_DAYS = [150];

export const TOPICS: Topic[] = [
  { id: "cold_syrup", name: "SR-101 小兒感冒糖漿", kind: "drug", tier: "safe", blurb: "改良口味與劑量的兒童感冒糖漿，流感季賣得最好。", sig: "flu", p: [0.8, 0.7, 0.75, 0.92], cost: 5_000_000, peak: 44_800 },
  { id: "pollen_drops", name: "SR-102 花粉症點眼液", kind: "drug", tier: "safe", blurb: "不含防腐劑的過敏眼藥水，花粉季搶手。", sig: "pollen", p: [0.8, 0.7, 0.75, 0.92], cost: 5_000_000, peak: 44_800 },
  { id: "pain_patch", name: "SR-103 長效鎮痛貼布", kind: "drug", tier: "safe", blurb: "貼一次管 12 小時的外用貼布，一年到頭都有人買。", sig: "flat", p: [0.82, 0.72, 0.75, 0.92], cost: 4_500_000, peak: 39_500 },
  { id: "derm_serum", name: "SR-104 敏感肌醫藥部外品保濕精華", kind: "drug", tier: "safe", blurb: "與皮膚科共同開發的保濕精華，美容與藥妝通路都賣。", sig: "flat", p: [0.8, 0.7, 0.75, 0.92], cost: 5_500_000, peak: 49_200 },
  { id: "bp_drug", name: "MR-201 新機轉降壓藥", kind: "drug", tier: "mid", blurb: "副作用較少的降壓藥，要通過兩期的人體試驗。", sig: "flat", p: [0.7, 0.5, 0.55, 0.9], cost: 12_000_000, peak: 180_500 },
  { id: "diabetes", name: "MR-202 糖尿病新藥", kind: "drug", tier: "mid", blurb: "一週打一次的注射劑，市場大、競爭也大。", sig: "flat", p: [0.7, 0.5, 0.55, 0.9], cost: 13_000_000, peak: 195_900 },
  { id: "antibiotic", name: "MR-203 抗菌藥", kind: "drug", tier: "mid", blurb: "對付抗藥菌的新抗生素，醫院搶著要，但流感季前後用量大增。", sig: "flu", p: [0.7, 0.5, 0.55, 0.9], cost: 11_000_000, peak: 165_200 },
  { id: "derm_cream", name: "MR-204 異位性皮膚炎外用藥", kind: "drug", tier: "mid", blurb: "不含類固醇的外用藥，花粉季皮膚症狀也會增加。", sig: "pollen", p: [0.7, 0.52, 0.55, 0.9], cost: 11_000_000, peak: 161_700 },
  { id: "oncology", name: "XR-301 抗癌新藥", kind: "drug", tier: "moon", blurb: "鎖定特定基因的標靶藥。失敗率高，成功就是長銷大藥。", sig: "flat", p: [0.6, 0.35, 0.4, 0.85], cost: 30_000_000, peak: 853_100 },
  { id: "alz", name: "XR-302 阿茲海默症藥", kind: "drug", tier: "moon", blurb: "延緩失智的新藥，三期試驗又長又貴。", sig: "flat", p: [0.6, 0.33, 0.4, 0.85], cost: 32_000_000, peak: 948_700 },
  { id: "regen", name: "XR-303 再生醫療製劑", kind: "drug", tier: "moon", blurb: "細胞製劑，單價極高，審查與量產都要小心。", sig: "flat", p: [0.58, 0.35, 0.42, 0.85], cost: 28_000_000, peak: 767_000 },
  { id: "ecg", name: "DV-401 攜帶式心電計", kind: "device", tier: "device", blurb: "診所用的小型心電計，裝在自家診所能多收檢查費。", sig: "flat", p: [0.75], cost: 3_000_000, peak: 21_000 },
  { id: "washer", name: "DV-402 內視鏡洗淨機", kind: "device", tier: "device", blurb: "診所與牙科都要的洗淨機，穩定的耗材生意。", sig: "flat", p: [0.75], cost: 3_200_000, peak: 22_400 },
  { id: "bone", name: "DV-403 骨密度測定器", kind: "device", tier: "device", blurb: "藥局也能放的簡易測定器，帶動保健品銷售。", sig: "flat", p: [0.72], cost: 2_800_000, peak: 20_500 },
];
export const TOPIC_BY_ID: Record<string, Topic> = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

export const RND = {
  /** 研究所：同時進行的研發數＝研究所數，最多 3 條 */
  maxPipes: 3,
  assetCost: 20_000_000,
  labDay: vScale(12_000),
  /** 一期到三期的失敗率調整：加碼 +10 個百分點、成本 +50%、工期 ×0.75 */
  boostP: 0.1,
  boostCost: 0.5,
  boostDays: 0.75,
  pCap: 0.95,
  /** 每條研發最長等待決策的天數（超過就自動放棄，免得占著研究所） */
  gateDays: 30,
  /** 立項候選：每 30 天換一批，幾個 */
  offerWindow: 30,
  offerCount: 6,
  /** 專利期間（遊戲日）、專利後學名藥侵蝕：衰減時間常數與最低比例 */
  patentDays: 2000,
  patentSpread: 90,
  genericTau: 70,
  genericFloor: 0.25,
  /** 上市後銷售爬坡天數；醫療器材過時：超過這麼多天後逐漸掉到 50% */
  ramp: 90,
  deviceLife: 540,
  /** 銷貨成本占營收比例 */
  cogs: { drug: 0.3, device: 0.5 },
  /** 召回：每個上市產品每天的基準機率（品管 0／1／2 級依序 ×1／0.6／0.3）、品管日費、停售天數、口碑扣分 */
  recallP: 0.0008,
  qcMult: [1, 0.6, 0.3] as number[],
  qcDay: [0, vScale(6_000), vScale(15_000)] as number[],
  recallHalt: 20,
  recallRep: 15,
  /** 召回賠償：累計營收的 30% 為上限（含回收費）；回收費＝10 天滿銷營收的一半 */
  recallCap: 0.3,
  recallFeeDays: 10,
  /** 治験協力（商場的診所、牙科每間 −3% 二～三期成本，最多 −15%） */
  assistPer: 0.03,
  assistCap: 0.15,
  /** 自家供貨：商場健康／美容類店的進貨折扣（1／2 級），需要上市產品數、營運成本占折扣的比例 */
  supplyDisc: [0, 0.02, 0.04] as number[],
  supplyNeed: [0, 1, 2] as number[],
  supplyBear: 0.7,
  /** 器材讓自家診所每位病人的診療報酬 +6%（最多 +18%） */
  deviceFee: 0.06,
  deviceFeeCap: 0.18,
} as const;

export const HEALTH_SUPPLY_CATEGORIES = ["drugstore", "cosmetics", "clinic", "dental", "spa", "salon", "nail"];

export interface RndProject {
  id: string;
  topic: string;
  /** 目前階段（藥 1–4：一期、二期、三期、審查；器材 1） */
  phase: number;
  /** run＝進行中、gate＝等你決定下一步 */
  state: "run" | "gate";
  /** 這個階段結束的遊戲日；gate 時是等待的起日 */
  due: number;
  boosted?: boolean;
  /** 已投入（基準金額，未乘 vScale；失敗全沉沒） */
  spent: number;
  seed: number;
}

export interface RndProduct {
  id: string;
  topic: string;
  since: number;
  patentEnd: number;
  /** 累計營收（基準金額） */
  cum: number;
  /** 停售到這天（召回） */
  halt?: number;
  recalls: number;
  seed: number;
}

export interface RndState {
  seq: number;
  projects: RndProject[];
  products: RndProduct[];
  /** 已失敗的專案數與已沉沒的金額（基準） */
  failed: number;
  sunk: number;
}

function h32(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
const u01 = (a: number, b: number): number => h32(a, b) / 4294967296;

export const phasesOf = (t: Topic): number => t.p.length;
const sharesOf = (t: Topic): number[] => (t.kind === "device" ? DEVICE_SHARE : DRUG_SHARE);
const baseDaysOf = (t: Topic): number[] => (t.kind === "device" ? DEVICE_DAYS : DRUG_DAYS);
export const PHASE_NAME = ["一期試驗", "二期試驗", "三期試驗", "上市審查"];
export const phaseName = (t: Topic, phase: number): string => (t.kind === "device" ? "認證試驗" : PHASE_NAME[phase - 1] ?? "");

/** 治験協力的成本折扣（商場診所／牙科數） */
export const assistOf = (clinicalShops: number): number => Math.min(RND.assistCap, RND.assistPer * Math.max(0, clinicalShops));

/** 某階段的成本（已乘 vScale）；二、三期享有治験協力折扣 */
export function phaseCost(t: Topic, phase: number, boosted: boolean, clinicalShops: number): number {
  const base = t.cost * sharesOf(t)[phase - 1]! * (boosted ? 1 + RND.boostCost : 1);
  const assist = t.kind === "drug" && (phase === 2 || phase === 3) ? 1 - assistOf(clinicalShops) : 1;
  return Math.round(vScale(base * assist));
}
/** 階段天數：基準 ±20%（每個專案各自不同），加碼 ×0.75 */
export function phaseDays(t: Topic, phase: number, seed: number, boosted: boolean): number {
  const base = baseDaysOf(t)[phase - 1]!;
  const jitter = 0.8 + u01(seed, phase * 31 + 7) * 0.4;
  return Math.max(5, Math.round(base * jitter * (boosted ? RND.boostDays : 1)));
}
/** 這一階段的成功率（加碼＋10 個百分點） */
export const phaseP = (t: Topic, phase: number, boosted: boolean): number => Math.min(RND.pCap, t.p[phase - 1]! + (boosted ? RND.boostP : 0));

export const rndOf = (deep: { rnd?: RndState }): RndState => (deep.rnd ??= { seq: 0, projects: [], products: [], failed: 0, sunk: 0 });

/** 立項候選：每 30 天一批，依「世界種子」決定；不含已在做或已上市的題目 */
export function offersOf(day: number, salt: number, taken: Set<string>): Topic[] {
  const win = Math.floor(day / RND.offerWindow);
  const scored = TOPICS.map((t) => ({ t, k: h32(h32(salt, win), t.id.length * 7919 + t.id.charCodeAt(0) * 31 + t.id.charCodeAt(t.id.length - 1)) })).sort((a, b) => a.k - b.k);
  const out: Topic[] = [];
  // 保證至少有一個器材與一個穩健題目
  const pick = (f: (t: Topic) => boolean) => {
    const hit = scored.find((x) => f(x.t) && !out.includes(x.t) && !taken.has(x.t.id));
    if (hit) out.push(hit.t);
  };
  pick((t) => t.tier === "device");
  pick((t) => t.tier === "safe");
  for (const x of scored) {
    if (out.length >= RND.offerCount) break;
    if (!out.includes(x.t) && !taken.has(x.t.id)) out.push(x.t);
  }
  return out;
}

/** 啟動一個專案（成本由呼叫端扣）；回傳專案 */
export function newProject(r: RndState, t: Topic, day: number, salt: number, clinicalShops: number): { project: RndProject; cost: number } {
  r.seq += 1;
  const seed = h32(h32(salt, r.seq), t.id.length * 977 + t.id.charCodeAt(2));
  const p: RndProject = { id: `P${r.seq}`, topic: t.id, phase: 1, state: "run", due: 0, spent: 0, seed };
  p.due = day + phaseDays(t, 1, seed, false);
  const cost = phaseCost(t, 1, false, clinicalShops);
  p.spent = cost / vScale(1);
  r.projects.push(p);
  return { project: p, cost };
}

/** 進入下一階段（gate 時按「繼續」或「加碼」）；回傳這一階段要付的成本（已乘 vScale） */
export function startPhase(p: RndProject, day: number, boost: boolean, clinicalShops: number): number {
  const t = TOPIC_BY_ID[p.topic]!;
  p.boosted = boost;
  p.state = "run";
  p.due = day + phaseDays(t, p.phase, p.seed, boost);
  const cost = phaseCost(t, p.phase, boost, clinicalShops);
  p.spent += cost / vScale(1);
  return cost;
}

/**
 * 每日推進：階段到期就抽成敗（以專案種子決定，同一專案同一階段結果固定，重算不變）。
 * 成功 → 藥進入 gate、等玩家決定；器材與審查通過 → 上市。失敗 → 專案消失、成本全沉沒。逾時沒決策 → 自動放棄。
 */
export function rndAdvance(r: RndState, day: number): string[] {
  const logs: string[] = [];
  for (const p of [...r.projects]) {
    const t = TOPIC_BY_ID[p.topic];
    if (!t) {
      r.projects = r.projects.filter((x) => x !== p);
      continue;
    }
    if (p.state === "gate") {
      if (day - p.due >= RND.gateDays) {
        r.projects = r.projects.filter((x) => x !== p);
        r.failed += 1;
        r.sunk += p.spent;
        logs.push(`⌛ 「${t.name}」等太久沒有決定，研究團隊解散，已投入的成本全沉沒。`);
      }
      continue;
    }
    if (day < p.due) continue;
    const ok = u01(p.seed, p.phase * 131 + 3) < phaseP(t, p.phase, !!p.boosted);
    if (!ok) {
      r.projects = r.projects.filter((x) => x !== p);
      r.failed += 1;
      r.sunk += p.spent;
      logs.push(`🧪 「${t.name}」${phaseName(t, p.phase)}沒有通過，專案終止——已投入的成本全沉沒。`);
      continue;
    }
    if (p.phase >= phasesOf(t)) {
      r.projects = r.projects.filter((x) => x !== p);
      const prod: RndProduct = {
        id: `R${p.id.slice(1)}`,
        topic: t.id,
        since: day,
        patentEnd: day + (t.kind === "drug" ? RND.patentDays + Math.floor(u01(p.seed, 99) * RND.patentSpread) : 99999),
        cum: 0,
        recalls: 0,
        seed: p.seed,
      };
      r.products.push(prod);
      logs.push(`💊 「${t.name}」${t.kind === "device" ? "通過認證" : "通過上市審查"}，開始銷售！`);
      continue;
    }
    p.phase += 1;
    p.state = "gate";
    p.due = day;
    logs.push(`✅ 「${t.name}」${phaseName(t, p.phase - 1)}通過，等你決定下一步（繼續、加碼或放棄）。`);
  }
  return logs;
}

/** 專利與生命週期：專利內＝1；專利後學名藥侵蝕到下限；器材超過壽命後逐漸掉到 50% */
export function lifeMult(prod: RndProduct, t: Topic, day: number): number {
  if (t.kind === "device") {
    const age = day - prod.since - RND.deviceLife;
    return age <= 0 ? 1 : 0.5 + 0.5 * Math.exp(-age / 200);
  }
  if (day <= prod.patentEnd) return 1;
  return RND.genericFloor + (1 - RND.genericFloor) * Math.exp(-(day - prod.patentEnd) / RND.genericTau);
}
export const inPatent = (prod: RndProduct, day: number): boolean => day <= prod.patentEnd;

export interface RndDayOut {
  /** 營收與銷貨成本（基準金額，未乘 vScale） */
  rev: number;
  cogs: number;
  /** 召回賠償與回收費（基準金額），今天發生才有 */
  recallCost: number;
  /** 上市產品數、進行中專案數 */
  products: number;
  pipes: number;
  logs: string[];
  /** 召回發生 → 口碑扣分 */
  repHit: number;
}

/** 銷售訊號倍率（flu／pollen 是今天實際發生的指數） */
const sigMult = (sig: TopicSig, flu: number, pollen: number): number => (sig === "flu" ? 0.3 + 0.7 * (flu / 1.2) : sig === "pollen" ? 0.12 + 0.88 * pollen : 1);

/** 每日：上市產品的營收、召回抽籤與賠償（決定性：以產品種子與日期為準） */
export function rndDay(r: RndState, day: number, flu: number, pollen: number, repM: number, qc: number): RndDayOut {
  const out: RndDayOut = { rev: 0, cogs: 0, recallCost: 0, products: r.products.length, pipes: r.projects.length, logs: [], repHit: 0 };
  for (const prod of r.products) {
    const t = TOPIC_BY_ID[prod.topic];
    if (!t) continue;
    const halted = prod.halt !== undefined && day < prod.halt;
    if (!halted) {
      const ramp = Math.min(1, (day - prod.since + 1) / RND.ramp);
      const sales = t.peak * ramp * lifeMult(prod, t, day) * sigMult(t.sig, flu, pollen) * repM;
      prod.cum += sales;
      out.rev += sales;
      out.cogs += sales * RND.cogs[t.kind];
    }
    // 召回：停售期間不再抽；機率受品管等級影響
    if (!halted && u01(prod.seed, day * 17 + 5) < RND.recallP * (RND.qcMult[qc] ?? 1)) {
      const fee = t.peak * RND.recallFeeDays * 0.5;
      // 回收費固定；賠償＝累計營收的 15%，合計不超過累計營收的 30%（早期產品至少付回收費）
      out.recallCost += Math.max(fee, Math.min(fee + prod.cum * 0.15, prod.cum * RND.recallCap));
      prod.halt = day + RND.recallHalt;
      prod.recalls += 1;
      out.repHit += RND.recallRep;
      out.logs.push(`🚨 「${t.name}」發生品質問題，主動召回並停售 ${RND.recallHalt} 天；回收與賠償費用已入帳。`);
    }
  }
  return out;
}

/** 商場健康／美容類店的進貨倍率（自家供貨）；沒有事業或方案未開或上市產品不夠＝1 */
export function healthSupplyMult(deep: { supply?: number; rnd?: RndState } | undefined, category: string): number {
  if (!deep || !HEALTH_SUPPLY_CATEGORIES.includes(category)) return 1;
  const tier = deep.supply ?? 0;
  if (tier <= 0) return 1;
  if ((deep.rnd?.products.length ?? 0) < RND.supplyNeed[tier]!) return 1;
  return 1 - RND.supplyDisc[tier]!;
}

/** 器材對自家診所診療報酬的加成（每件上市器材 +6%，最多 +18%） */
export const deviceFeeMult = (r: RndState | undefined): number => 1 + Math.min(RND.deviceFeeCap, RND.deviceFee * (r?.products.filter((p) => TOPIC_BY_ID[p.topic]?.kind === "device").length ?? 0));
