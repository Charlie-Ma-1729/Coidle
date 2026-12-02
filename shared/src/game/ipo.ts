// 玩家集團 IPO（階段 6.1，一級市場；2026-12-02 改成「集團」才能上市）：集團把一批新股公開賣給其他玩家，募到的錢進集團庫（舊集團＝商場現金）。
// 上市主體是集團（商場只是旗下事業之一，沒開集團的商場不能發行）；估值是 mallBookValue，本來就含集團庫與各事業現金。
// 只有純規則與型別；握手、錢包與商場帳在 server/src/world/ipo.ts。資金路徑與守恆見 docs/group-ma.md §4.7、securities.ts。
// 這個檔只管「發行」；上市後的二級市場在 server/src/world/book.ts、TOB 在 tob.ts（都已做）。

export const IPO = {
  /** 累計營業額下限（和集團設立同一把尺；上市前提是已設立集團） */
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
  /** 集團設立滿幾個遊戲日才能上市（2026-12-02：避免設立集團後立刻上市） */
  minGroupDays: 30,
  /** 旗下事業數下限（含商場本身；也就是商場以外至少要有 minVentures - 1 個事業） */
  minVentures: 2,
  /** 發行費：發行人付、募得金額的這個比例，離開遊戲（對照現實承銷費＋上市費約 4–7%） */
  issuerFeeRate: 0.05,
  /** 商場落後伺服器超過這麼多 tick 就先不結算（金融落後門檻 0–1 遊戲日；超過 3 天仍沒追上就整檔取消、全額退款） */
  maxSettleWaitMs: 3 * 4 * 3_600_000,
};

export type IpoStatus = "open" | "done" | "cancelled" | "failed" | "delisted";

export interface IpoFacts {
  /** 已經設立集團（上市主體是集團） */
  hasGroup: boolean;
  totalRevenue: number;
  /** 集團設立至今幾個遊戲日 */
  groupDays: number;
  /** 旗下事業數（含商場本身） */
  ventureCount: number;
  /** 最近 7 個營業日賺錢的天數 */
  profitDays: number;
  /** 流通在外股數 */
  outstanding: number;
}

/** 這個集團能不能發行這麼多股；可以回 null，不行回原因 */
export function ipoBlocker(f: IpoFacts, offered: number): string | null {
  if (!f.hasGroup) return "要先設立集團才能公開發行（上市的是集團，不是單一商場）";
  if (f.totalRevenue < IPO.minRevenue) return `累計營業額要達 ¥${IPO.minRevenue.toLocaleString("en-US")}`;
  if (f.groupDays < IPO.minGroupDays) return `集團要設立滿 ${IPO.minGroupDays} 個遊戲日（目前 ${Math.max(0, Math.floor(f.groupDays))} 天）`;
  if (f.ventureCount < IPO.minVentures) return `旗下要有至少 ${IPO.minVentures} 個事業（含商場；目前 ${f.ventureCount} 個）`;
  if (f.profitDays < IPO.minProfitDays) return `最近 7 個營業日要有 ${IPO.minProfitDays} 天以上是賺錢的`;
  if (!Number.isInteger(offered) || offered < IPO.minOffered) return `一次至少釋出 ${IPO.minOffered} 股（整數）`;
  const max = ipoMaxOffered(f.outstanding);
  if (offered > max) return `一次最多釋出流通股的 ${Math.round(IPO.maxOfferPct * 100)}%（約 ${max.toLocaleString()} 股）`;
  return null;
}

/** 發行費（發行人付，離開遊戲）：募得金額 × 費率，四捨五入；沒募到錢就是 0 */
export const ipoIssuerFee = (raised: number): number => (raised > 0 ? Math.round(raised * IPO.issuerFeeRate) : 0);

/** 發行 offered 股後，現有股東的持股比例會變成原本的幾倍（0–1）；掌權人要守住 50%，目前持股比例得 ≥ 0.5 ÷ 這個倍數（最壞情況：新股全部新發） */
export const ipoDilutionFactor = (outstanding: number, offered: number): number => (outstanding > 0 ? outstanding / (outstanding + Math.max(0, offered)) : 1);

export const ipoMaxOffered =(outstanding: number): number => Math.floor(outstanding * IPO.maxOfferPct);
export const ipoInvestorCap = (offered: number): number => Math.max(1, Math.floor(offered * IPO.maxPerInvestorPct));

// ───────── 畫面用的檢視 ─────────
export interface IpoOfferView {
  id: number;
  mallId: number;
  /** 掛牌名稱（有集團就是集團名，否則商場名） */
  mallName: string;
  /** 主力事業（集團旗下價值最大的事業；商場本身也算一個）。和 40 檔虛構標的的「主力事業」註解同一種呈現 */
  mainBusiness?: string;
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
