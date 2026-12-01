// 玩家商場 IPO（階段 6.1，一級市場）：商場把一批新股公開賣給其他玩家，募到的錢進商場現金。
// 只有純規則與型別；握手、錢包與商場帳在 server/src/world/ipo.ts。資金路徑與守恆見 docs/group-ma.md §4.7、securities.ts。
// 這一版只有「發行」：上市後的二級市場（掛 グロース、依伺服器 tick 定價）、TOB 都還沒做。

export const IPO = {
  /** 商場等級下限 */
  minLevel: 5,
  /** 累計營業額下限（和集團設立同一把尺） */
  minRevenue: 2_000_000_000,
  /** 最近 7 個營業日要有幾天是賺錢的 */
  minProfitDays: 5,
  /** 一次最多釋出流通股的幾 % */
  maxOfferPct: 0.3,
  /** 一次最少釋出幾股 */
  minOffered: 50,
  /** 單一投資人最多認購釋出量的幾 % */
  maxPerInvestorPct: 0.4,
  /** 認購期間（真實時間，約 3 遊戲日） */
  windowMs: 12 * 3_600_000,
  /** 兩次發行之間至少隔這麼久（真實時間） */
  cooldownMs: 7 * 86_400_000,
  /** 商場落後伺服器超過這麼多 tick 就先不結算（金融落後門檻 0–1 遊戲日；超過 3 天仍沒追上就整檔取消、全額退款） */
  maxSettleWaitMs: 3 * 4 * 3_600_000,
};

export type IpoStatus = "open" | "done" | "cancelled" | "failed";

export interface IpoFacts {
  level: number;
  totalRevenue: number;
  /** 最近 7 個營業日賺錢的天數 */
  profitDays: number;
  /** 流通在外股數 */
  outstanding: number;
}

/** 這座商場能不能發行這麼多股；可以回 null，不行回原因 */
export function ipoBlocker(f: IpoFacts, offered: number): string | null {
  if (f.level < IPO.minLevel) return `商場要 Lv${IPO.minLevel} 以上才能公開發行`;
  if (f.totalRevenue < IPO.minRevenue) return `累計營業額要達 ¥${IPO.minRevenue.toLocaleString("en-US")}`;
  if (f.profitDays < IPO.minProfitDays) return `最近 7 個營業日要有 ${IPO.minProfitDays} 天以上是賺錢的`;
  if (!Number.isInteger(offered) || offered < IPO.minOffered) return `一次至少釋出 ${IPO.minOffered} 股（整數）`;
  const max = ipoMaxOffered(f.outstanding);
  if (offered > max) return `一次最多釋出流通股的 ${Math.round(IPO.maxOfferPct * 100)}%（約 ${max.toLocaleString()} 股）`;
  return null;
}

export const ipoMaxOffered = (outstanding: number): number => Math.floor(outstanding * IPO.maxOfferPct);
export const ipoInvestorCap = (offered: number): number => Math.max(1, Math.floor(offered * IPO.maxPerInvestorPct));

// ───────── 畫面用的檢視 ─────────
export interface IpoOfferView {
  id: number;
  mallId: number;
  mallName: string;
  /** 每股發行價（公開公式：估值不低於淨資產、除以流通股） */
  price: number;
  offered: number;
  /** 已經有多少股的認購（超額時按比例配售） */
  ordered: number;
  status: IpoStatus;
  opensAt: number;
  closesAt: number;
  /** 結束後：實際配售股數與募得金額 */
  sold?: number;
  raised?: number;
  /** 我的認購股數（沒下單就沒有）與已預扣金額 */
  mine?: { shares: number; reserved: number };
  /** 單一投資人上限股數 */
  cap: number;
  /** 我是不是這座商場的內部人（成員、離開者、≥ 20% 股東不能認購） */
  insider?: boolean;
}
