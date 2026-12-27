// 人力派遣的客戶契約（docs/reality-overhaul-plan.md §3）：人要派到客戶那裡才算稼働；契約約 3 個月，到期看表現續約。
// 沒派出去的登錄人員只能接日雇零工。純函式、決定性。
import type { StaffingState } from "./ventures";

export interface StaffContract {
  id: number;
  client: string;
  heads: number;
  /** 相對於基本派遣報價的倍率 */
  rate: number;
  /** 邀約：回覆期限；已簽：契約到期日 */
  until: number;
}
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
    const rate = Math.round((0.9 + ((r >>> 8) % 40) / 100) * 100) / 100;
    const client = CLIENTS[(r >>> 16) % CLIENTS.length]!;
    v.offers.push({ id: (v.cseq = (v.cseq ?? 0) + 1), client, heads: size, rate, until: day + STAFF_CLIENT.replyDays });
    logs.push(`📨 ${client} 想找 ${size} 位派遣人員（單價 ×${rate.toFixed(2)}）。`);
  }
  return logs;
}

export function acceptStaffOffer(v: StaffingState, id: number, day: number): string | null {
  const o = v.offers?.find((x) => x.id === id);
  if (!o || o.until <= day) return "這個邀約已經不在了";
  if ((v.contracts ?? []).length >= STAFF_CLIENT.maxContracts) return `同時最多 ${STAFF_CLIENT.maxContracts} 張契約`;
  if (staffFill(v).idle < o.heads) return `閒置人手不夠（需要 ${o.heads} 人），先招募`;
  v.offers = v.offers!.filter((x) => x !== o);
  v.contracts = [...(v.contracts ?? []), { ...o, until: day + STAFF_CLIENT.days }];
  return null;
}
