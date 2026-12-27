// 人力派遣的客戶契約（docs/reality-overhaul-plan.md §3）：人要派到客戶那裡才算稼働；契約約 3 個月，到期看表現續約。
// 沒派出去的登錄人員只能接日雇零工。純函式、決定性。
import { vScale } from "./economy";
import { calendarDay } from "./calendar";
import type { StaffingState } from "./ventures";

export interface StaffContract {
  id: number;
  client: string;
  heads: number;
  /** 相對於基本派遣報價的倍率 */
  rate: number;
  /** 邀約：回覆期限；已簽：契約到期日 */
  until: number;
  job?: StaffJob;
}
/** 派遣職種：單價倍率、開講座的費用（0＝不用）、比較缺人的月份 */
export type StaffJob = "light" | "factory" | "office" | "sales" | "care" | "it";
export const STAFF_JOBS: Record<StaffJob, { name: string; mult: number; cert: number; months: number[]; days: number }> = {
  light: { name: "倉儲輕作業", mult: 1, cert: 0, months: [7, 11, 12], days: 90 },
  factory: { name: "製造產線", mult: 1.05, cert: 0, months: [1, 2, 9, 10], days: 90 },
  office: { name: "一般事務", mult: 1.15, cert: vScale(3_000_000), months: [3, 4, 9], days: 90 },
  sales: { name: "販售接客", mult: 1.1, cert: vScale(2_000_000), months: [6, 11, 12], days: 60 },
  care: { name: "介護照護", mult: 1.3, cert: vScale(8_000_000), months: [1, 4, 8, 12], days: 180 },
  it: { name: "IT 工程", mult: 1.65, cert: vScale(15_000_000), months: [4, 10], days: 180 },
};
export const STAFF_JOB_IDS = Object.keys(STAFF_JOBS) as StaffJob[];
export const hasCert = (v: { certs?: string[] }, job: StaffJob): boolean => !STAFF_JOBS[job].cert || !!v.certs?.includes(job);

export const STAFF_CLIENT = {
  days: 90,
  replyDays: 10,
  offerEvery: 4,
  maxOffers: 4,
  maxContracts: 8,
  /** 沒派出去的人接日雇零工的成數 */
  spot: 0.45,
  renewBase: 0.55,
} as const;
const CLIENTS = ["みなと倉庫", "朝霧ホテル", "ひなたコールセンター", "夕凪食品工場", "あおぞら物産", "月灯百貨", "湾岸イベント", "北町医療事務センター", "南台テック", "川沿いベーカリー"];

const h = (a: number, b: number): number => {
  let x = Math.imul((a ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ (b >>> 0);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};

/** 依序分配人手：回傳每張契約實際派到幾人與剩下的閒置人數 */
export function staffFill(v: StaffingState): { filled: number[]; idle: number } {
  let left = v.workers;
  const filled = (v.contracts ?? []).map((c) => {
    const n = Math.min(left, c.heads);
    left -= n;
    return n;
  });
  return { filled, idle: left };
}

/** 每日：舊存檔補初始契約、到期續約、邀約進出。回傳要寫進紀錄的訊息 */
export function staffClientsDaily(v: StaffingState, day: number, seed: number, shops: number): string[] {
  const logs: string[] = [];
  if (!v.contracts) {
    // 原本就在派的人視為已經有客戶
    v.contracts = v.workers > 0 ? [{ id: (v.cseq = (v.cseq ?? 0) + 1), client: CLIENTS[h(seed, 1) % CLIENTS.length]!, heads: v.workers, rate: 1, until: day + STAFF_CLIENT.days }] : [];
  }
  const skill = Math.min(0.3, ((v.xp.dispatch ?? 0) / 400) * (v.focus === "dispatch" ? 1.5 : 1));
  const price = v.priceMult ?? 1;
  v.contracts = v.contracts.filter((c) => {
    if (c.until > day) return true;
    const p = STAFF_CLIENT.renewBase + skill - Math.max(0, price - 1) * 0.8;
    if ((h(seed ^ c.id, day) % 1000) / 1000 < p) {
      c.until = day + STAFF_CLIENT.days;
      logs.push(`🤝 ${c.client} 續約了（${c.heads} 人）。`);
      return true;
    }
    logs.push(`📄 ${c.client} 的派遣契約到期，沒有續約。`);
    return false;
  });
  v.offers = (v.offers ?? []).filter((o) => o.until > day);
  if (day % STAFF_CLIENT.offerEvery === 0 && v.offers.length < STAFF_CLIENT.maxOffers) {
    const r = h(seed ^ 0x57a, day);
    const size = 2 + (r % (4 + Math.min(12, shops)));
    // 當月缺人的職種比較常上門、單價也高一點
    const month = calendarDay(day).m;
    const pool = STAFF_JOB_IDS.flatMap((j) => (STAFF_JOBS[j].months.includes(month) ? [j, j, j] : [j]));
    const job = pool[(r >>> 4) % pool.length]!;
    const rate = Math.round((0.9 + ((r >>> 8) % 40) / 100) * STAFF_JOBS[job].mult * (STAFF_JOBS[job].months.includes(month) ? 1.08 : 1) * 100) / 100;
    const client = CLIENTS[(r >>> 16) % CLIENTS.length]!;
    v.offers.push({ id: (v.cseq = (v.cseq ?? 0) + 1), client, job, heads: size, rate, until: day + STAFF_CLIENT.replyDays });
    logs.push(`📨 ${client} 想找 ${size} 位${STAFF_JOBS[job].name}人員（單價 ×${rate.toFixed(2)}）。`);
  }
  return logs;
}

export function acceptStaffOffer(v: StaffingState, id: number, day: number): string | null {
  const o = v.offers?.find((x) => x.id === id);
  if (!o || o.until <= day) return "這個邀約已經不在了";
  if ((v.contracts ?? []).length >= STAFF_CLIENT.maxContracts) return `同時最多 ${STAFF_CLIENT.maxContracts} 張契約`;
  if (o.job && !hasCert(v, o.job)) return `要先開「${STAFF_JOBS[o.job].name}」研修講座`;
  if (staffFill(v).idle < o.heads) return `閒置人手不夠（需要 ${o.heads} 人），先招募`;
  v.offers = v.offers!.filter((x) => x !== o);
  v.contracts = [...(v.contracts ?? []), { ...o, until: day + (o.job ? STAFF_JOBS[o.job].days : STAFF_CLIENT.days) }];
  return null;
}
