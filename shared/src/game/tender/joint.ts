// 共同企業體標案（T2a）：大案要集團裡好幾個事業一起投（現實的公共工程「JV」）。純函式、決定性。設計見 docs/group-interaction.md「標案」。
// 跟單一事業的標案（index.ts）的差別：
//  - 預算大（每日 ¥22–60 萬），單一事業的「合約合計 ≤ 日營收 30%」吃不下，要由 2–3 個事業分攤；
//  - 案子要求不同種類的事業各出一份力（例如站前再開發＝物流＋廣告＋飯店）；
//  - 投標主體是集團（帳在 GroupState.tj），得標後各成員簽一份自己的合約（沿用 TenderContract，履約、出狀況、違約都各自算）。
import { GRADE_ORDER, ISSUERS, type RivalNote, TENDER, WORLD_SEED, creditOf, depositFor, gradeAtLeast, gradeFor, h32, hs, qualityOf, rivalPool, rnd, round2, roundTo, scoreOf, type Rival, type Tender, type TenderBook, type TenderGrade } from "./index";
import { vScale } from "../economy";

export const JOINT = {
  /** 成員數範圍 */
  minMembers: 2,
  maxMembers: 3,
  /** 每個成員最少出多少比例（%） */
  minSharePct: 20,
  /** 集團同時最多幾件共同投標 */
  maxOpenBids: 2,
  /** 公告：每天出現的機率（%） */
  dailyPct: 22,
  /** 異業合作的品質加成（成員來自不同種類事業時）：協調好比較容易做出成果 */
  mixedQualityBonus: 3,
};

export interface JointType {
  id: string;
  title: string;
  /** 能參加的事業種類（baseKind）；成員必須來自這份清單，且至少要有 2 種不同的 */
  kinds: string[];
  daily: [number, number];
  period: [number, number];
  minGrade: TenderGrade;
  issuers?: string[];
}

export const JOINT_TYPES: JointType[] = [
  { id: "station-redev", title: "站前再開發・複合設施營運", kinds: ["logistics", "ads", "hotel"], daily: [vScale(240_000), vScale(520_000)], period: [30, 50], minGrade: "C", issuers: ["iss:osaka-urban", "iss:osaka-city-econ", "iss:kyoto-city", "iss:hyogo-kobe"] },
  { id: "disaster-bcp", title: "廣域防災整備（物資・電力・宣導）", kinds: ["logistics", "energy", "ads"], daily: [vScale(260_000), vScale(560_000)], period: [30, 60], minGrade: "C", issuers: ["iss:osaka-bosai", "iss:hyogo-pref", "iss:kinki-bureau"] },
  { id: "tourism-year", title: "觀光年度企劃（住宿・宣傳・運輸）", kinds: ["hotel", "ads", "logistics"], daily: [vScale(220_000), vScale(480_000)], period: [30, 45], minGrade: "C", issuers: ["iss:kyoto-pref", "iss:nara-pref", "iss:wakayama-pref", "iss:kyoto-city"] },
  { id: "green-island", title: "離島與山間綜合供給（電力・住宿・物流）", kinds: ["energy", "hotel", "logistics"], daily: [vScale(280_000), vScale(600_000)], period: [35, 60], minGrade: "B", issuers: ["iss:wakayama-pref", "iss:hyogo-pref"] },
];
export const JOINT_BY_ID: Record<string, JointType> = Object.fromEntries(JOINT_TYPES.map((x) => [x.id, x]));

export interface JointTender extends Tender {
  /** 共同企業體標案（kind 固定 "joint"） */
  joint: true;
  kinds: string[];
}

/** 某一天新公告的共同企業體標案（決定性；每天最多 1 件） */
export function jointAnnouncedOn(day: number): JointTender[] {
  const base = h32(h32(WORLD_SEED, day), hs("joint"));
  if (base % 100 >= JOINT.dailyPct) return [];
  const type = JOINT_TYPES[h32(base, 1) % JOINT_TYPES.length]!;
  const pool = type.issuers ? ISSUERS.filter((x) => type.issuers!.includes(x.id)) : ISSUERS;
  const issuer = pool[h32(base, 2) % pool.length]!;
  const budget = roundTo(type.daily[0] + rnd(base, 3) * (type.daily[1] - type.daily[0]), 1000);
  const period = type.period[0] + (h32(base, 4) % (type.period[1] - type.period[0] + 1));
  const pw = 0.4 + rnd(base, 5) * 0.2; // 價格 40–60%：大案更看重品質
  const cw = 0.12 + rnd(base, 6) * 0.1;
  const weights = { price: round2(pw), credit: round2(cw), quality: round2(1 - round2(pw) - round2(cw)) };
  const names = rivalPool();
  const nr = 3 + (h32(base, 7) % 3); // 3–5 家
  const rivals: Rival[] = [];
  const used = new Set<string>();
  for (let r = 0; r < nr && names.length > 0; r++) {
    let name = names[h32(base, 10 + r) % names.length]!;
    for (let k = 1; used.has(name) && k < 8; k++) name = names[h32(base, 10 + r + k * 37) % names.length]!;
    used.add(name);
    rivals.push({ name, quality: Math.round(42 + rnd(base, 20 + r) * 40), priceRatio: round2(0.8 + rnd(base, 30 + r) * 0.17), credit: Math.round(48 + rnd(base, 40 + r) * 25) });
  }
  return [{ id: `J${day}-0`, kind: "joint", typeId: type.id, title: type.title, issuer, size: "L", announced: day, closes: day + TENDER.window, period, budget, minGrade: type.minGrade, weights, rivals, joint: true, kinds: type.kinds }];
}

export function jointOpenOn(day: number): JointTender[] {
  const out: JointTender[] = [];
  for (let d = day - TENDER.window; d <= day; d++) for (const x of jointAnnouncedOn(d)) if (x.closes >= day) out.push(x);
  return out;
}
export function jointById(id: string): JointTender | undefined {
  const m = /^J(\d+)-0$/.exec(id);
  return m ? jointAnnouncedOn(Number(m[1])).find((x) => x.id === id) : undefined;
}

// ───────── 集團的共同投標帳 ─────────
export interface JointBid {
  tenderId: string;
  /** 全案每日報價（¥） */
  price: number;
  /** 各成員（事業 key）的出資比例（0–1，加總 1） */
  shares: Record<string, number>;
  /** 各成員已付的保證金 */
  deposits: Record<string, number>;
  /** 投標當下凍結的品質與信用（依出資比例加權） */
  quality: number;
  credit: number;
  at: number;
  /** 玩家集團互搶（D3）：識別碼 */
  nonce?: number;
  /** 跨集團共同投標（D3）：另一個集團的出資比例與協議編號；這份帳只記我方的成員，開標時結果兩邊一致 */
  ext?: { with: string; pct: number; dealId: number };
}
export interface JointBook {
  bids: Record<string, JointBid>;
  /** 待寄給其他玩家集團的投標通知（伺服器取走後清空） */
  outbox?: RivalNote[];
}
export const emptyJointBook = (): JointBook => ({ bids: {} });

/** 一個成員的事業狀態裡，投標檢查會用到的部分 */
export interface JointMember {
  key: string;
  /** 事業種類（baseKind） */
  kind: string;
  book: TenderBook | undefined;
  histDays: number;
  /** 近 7 日平均日營收（已扣掉現有政府合約的貢獻） */
  avgRevenue: number;
  cash: number;
  /** 事業自己的入札等級掛鉤（物流等） */
  gradeOf?: (pref: string) => TenderGrade | undefined;
}

/** 把出資比例（%）整理成 0–1；不合法回傳錯誤 */
export function parseShares(pct: Record<string, unknown> | undefined): { shares: Record<string, number> } | { error: string } {
  const entries = Object.entries(pct ?? {});
  if (entries.length < JOINT.minMembers || entries.length > JOINT.maxMembers) return { error: `共同企業體要 ${JOINT.minMembers}–${JOINT.maxMembers} 個事業` };
  let sum = 0;
  for (const [, v] of entries) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < JOINT.minSharePct) return { error: `每個成員至少要出資 ${JOINT.minSharePct}%（整數）` };
    sum += n;
  }
  if (sum !== 100) return { error: "出資比例加總要等於 100%" };
  return { shares: Object.fromEntries(entries.map(([k, v]) => [k, Number(v) / 100])) };
}

export const memberPrice = (price: number, share: number): number => Math.round(price * share);

/** 共同投標的品質／信用：依出資比例加權；成員來自 2 種以上不同事業時品質 +3 */
export function jointScoreParts(members: JointMember[], shares: Record<string, number>): { quality: number; credit: number } {
  let q = 0;
  let c = 0;
  for (const m of members) {
    const w = shares[m.key] ?? 0;
    q += w * qualityOf(m.histDays, m.book);
    c += w * creditOf(m.book);
  }
  const kinds = new Set(members.map((m) => m.kind));
  if (kinds.size >= 2) q += JOINT.mixedQualityBonus;
  return { quality: Math.min(100, Math.round(q * 100) / 100), credit: Math.round(c * 100) / 100 };
}

export const jointScore = (t: JointTender, price: number, quality: number, credit: number): number => scoreOf(t.weights, price, t.budget, quality, credit);

/** 共同投標前檢查；回傳錯誤訊息，通過回傳 null */
export function checkJointBid(book: JointBook | undefined, tender: JointTender, price: number, shares: Record<string, number>, members: JointMember[], day: number): string | null {
  if (day > tender.closes) return "這份標案已經截止";
  if (day < tender.announced) return "這份標案還沒公告";
  if (book?.bids[tender.id]) return "這份標案已經投過標了";
  if (Object.keys(book?.bids ?? {}).length >= JOINT.maxOpenBids) return `集團同時最多投 ${JOINT.maxOpenBids} 件共同標案`;
  if (!Number.isFinite(price) || !Number.isInteger(price)) return "報價無效";
  if (price > tender.budget) return `報價不能超過預算上限 ¥${tender.budget.toLocaleString("en-US")}`;
  if (price < Math.ceil(tender.budget * TENDER.floorRatio)) return `報價低於低價調查基準 ¥${Math.ceil(tender.budget * TENDER.floorRatio).toLocaleString("en-US")}，會被判定不適當`;
  const keys = Object.keys(shares);
  if (members.length !== keys.length || keys.some((k) => !members.some((m) => m.key === k))) return "找不到其中一個成員事業";
  if (members.some((m) => !tender.kinds.includes(m.kind))) return `這個案子只收 ${tender.kinds.join("、")} 這幾種事業`;
  if (new Set(members.map((m) => m.kind)).size < 2) return "共同企業體要有兩種以上不同的事業";
  const pref = tender.issuer.pref;
  for (const m of members) {
    const mine = memberPrice(price, shares[m.key]!);
    const grade = m.gradeOf?.(pref) ?? gradeFor(m.book, pref);
    if (!gradeAtLeast(grade, tender.minGrade)) return `入札資格不足：${m.key} 在這個府縣只有 ${grade} 級，案子要 ${tender.minGrade} 級以上（${GRADE_ORDER.slice(GRADE_ORDER.indexOf(tender.minGrade)).join("／")}）`;
    if (m.avgRevenue <= 0) return `${m.key} 還沒有營運紀錄，無法參加`;
    const active = (m.book?.contracts ?? []).reduce((a, c) => a + c.price, 0);
    if (active + mine > m.avgRevenue * TENDER.capShare) return `${m.key} 的合約金額會超過它日營收的 ${Math.round(TENDER.capShare * 100)}%（這次分到每日 ¥${mine.toLocaleString("en-US")}，還能承接 ¥${Math.max(0, Math.round(m.avgRevenue * TENDER.capShare - active)).toLocaleString("en-US")}）`;
    const dep = depositFor(mine, tender.period);
    if (m.cash < dep) return `${m.key} 的保證金不足：要 ¥${dep.toLocaleString("en-US")}`;
  }
  return null;
}
