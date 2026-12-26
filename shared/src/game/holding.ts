import { stationLand } from "./site/site";
import { BASE_STATIONS } from "./site/stations";
// 集團控股公司（docs/group-holding.md）第 2 期的純規則：總開關、股份分配、設立費分攤、掌權者、持股上限。
// 沒有 I/O；伺服器在 server/src/world/holding.ts。

/** 總開關（2026-12-03 打開）。關閉時：伺服器拒絕所有集團指令、集團身分沒有任何權限、介面不出現。測試要測舊流程時暫時設成 false */
export const GROUP_HOLDING = { enabled: true };

export const HOLDING = {
  shares: 10_000,
  /** 設立費 */
  fee: 600_000_000,
  /** 成立申請、持股出價、加入申請的有效期限（真實時間） */
  appTtlMs: 7 * 24 * 3_600_000, // 申請有效期：掌權者離線一兩天，回來還看得到（2026-12-18 由 12 小時拉長）
  minLevel: 5,
  minRevenue: 4_500_000_000,
  nameMax: 16,
};

/** 一座商場放進集團的持股 */
export interface Contribution {
  mallId: number;
  shares: number;
}

/** 依價值比例把 total 股分給各人（整數）；除不盡的零頭給 first。價值總和 ≤ 0 回 null */
export function splitByValue(values: number[], total: number, first = 0): number[] | null {
  const sum = values.reduce((a, v) => a + Math.max(0, v), 0);
  if (sum <= 0) return null;
  const out = values.map((v) => Math.floor((total * Math.max(0, v)) / sum));
  out[first] = (out[first] ?? 0) + total - out.reduce((a, b) => a + b, 0);
  return out;
}

/** 掌權者：持股過半的股東；沒有就是發起人（發起人已經不持股時＝持股最多的人） */
export function holdingController(holders: { userId: number; shares: number }[], total: number, founderId: number): number | null {
  const major = holders.find((h) => h.shares * 2 > total);
  if (major) return major.userId;
  if (holders.some((h) => h.userId === founderId && h.shares > 0)) return founderId;
  return [...holders].sort((a, b) => b.shares - a.shares || a.userId - b.userId)[0]?.userId ?? null;
}

/** 已經掌權別的集團的人，在這個集團最多持股 50%（不能過半） */
export function exceedsHoldingCap(sharesAfter: number, totalAfter: number, controlsOther: boolean): boolean {
  return controlsOther && sharesAfter * 2 > totalAfter;
}

export interface HoldingHolderView {
  userId: number;
  name: string;
  shares: number;
  pct: number;
  isController: boolean;
  /** 距上次上線幾天（≥ 7 才帶；畫面標示「N 天未上線」，≥ 10 天股利進託管） */
  daysOffline?: number;
}

export interface HoldingMallView {
  mallId: number;
  mallName: string;
  shares: number;
  pct: number;
  /** 這份持股的估值 */
  value: number;
  /** 集團在這座商場過半（掌權者是這座商場的管事者） */
  controlled: boolean;
}

export interface HoldingView {
  id: number;
  /** 集團本部（事業與集團庫的頁面） */
  hqId: number | null;
  name: string;
  total: number;
  cash: number;
  /** 各商場持股估值＋集團庫 */
  value: number;
  controllerId: number | null;
  holders: HoldingHolderView[];
  malls: HoldingMallView[];
  myShares: number;
  dividendReadyAt: number;
  /** 掌權者離線 ≥ 3 天時，這位股東今天還能免核准直接注入多少；沒有或 null＝要走申請 */
  capitalRoom?: number | null;
  /** 等我同意的加入／出讓申請件數（只有掌權者或代行者會大於 0） */
  waiting?: number;
}

export interface HoldingAppMemberView {
  userId: number;
  name: string;
  contributions: (Contribution & { mallName: string })[];
  value: number;
  groupShares: number;
  /** 這個人要從個人錢包付的設立費 */
  fee: number;
  confirmed: boolean;
}

export interface HoldingAppView {
  id: number;
  name: string;
  founderId: number;
  expiresAt: number;
  members: HoldingAppMemberView[];
  /** 用商場資金付的部分；consent＝還沒同意的股東名字（空＝已全體同意） */
  mallPay: { mallId: number; mallName: string; amount: number; waiting: string[] }[];
  /** 現在不能成立的原因（空＝大家確認後就會成立） */
  blocker: string | null;
}

/** 成立集團時可以放入的一份商場持股（畫面用） */
export interface HoldingOption {
  mallId: number;
  name: string;
  shares: number;
  total: number;
  level: number;
  revenue: number;
  funds: number;
  /** 這份持股的估值 */
  value: number;
}

/** 可以邀請合資或讓對方入股的玩家：和我同一座商場或同一個集團的人 */
export interface HoldingFriend {
  userId: number;
  name: string;
}

export interface HoldingSaleView {
  id: number;
  groupName: string;
  fromName: string;
  shares: number;
  pct: number;
  price: number;
  ctrlOk: boolean;
}

export interface HoldingOverview {
  groups: HoldingView[];
  apps: HoldingAppView[];
  sales: HoldingSaleView[];
  options: HoldingOption[];
  friends: HoldingFriend[];
}

/** 總部地租（每月）＝基數 × 該縣最貴車站的地價係數 */
export const HQ_RENT_BASE = 8_000_000;
export function hqRent(pref: string | undefined): number {
  const lands = BASE_STATIONS.filter((s) => s.pref === pref).map(stationLand);
  return lands.length ? Math.round(HQ_RENT_BASE * Math.max(...lands)) : 0;
}
