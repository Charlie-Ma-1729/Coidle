// 集團用公司資金買賣「其他玩家集團」的股份（docs/group-ma.md §10）的純規則。
// 對手是人、價格由玩家成交決定，所以要有 40 檔法人投資沒有的防線：公允價帶、每日額度、不買自己／關係人／互持、保守估值。
// 單一標的 10%、全部投資 40% 現金沿用 ma.ts 的 corporateCap；這裡只放新增的規則。

export const CORP_BOOK = {
  /** 公司單的限價相對公允價（估值÷流通股）最多偏離多少：買單 ≤ 公允價×(1+x)、賣單 ≥ 公允價×(1−x) */
  fairBandPct: 0.05,
  /** 一個滾動視窗內，公司買進玩家集團的股款（含還掛著的買單）合計 ≤ 公司現金的幾 % */
  dailyPct: 0.02,
  /** 上面那個視窗（真實時間，約 1 遊戲日） */
  windowMs: 4 * 3_600_000,
};

export type CorpSide = "buy" | "sell";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

/** 公司單的價格是否在公允價帶內；在內回 null */
export function corpBookPriceBlocker(side: CorpSide, price: number, fair: number): string | null {
  if (!(fair > 0)) return "這個集團的估值不足，沒辦法判斷公允價";
  const max = Math.round(fair * (1 + CORP_BOOK.fairBandPct) * 100) / 100;
  const min = Math.round(fair * (1 - CORP_BOOK.fairBandPct) * 100) / 100;
  if (side === "buy" && price > max) return `公司買單的限價不能高於公允價的 ${Math.round((1 + CORP_BOOK.fairBandPct) * 100)}%（公允價 ${fair.toLocaleString()}，上限 ${max.toLocaleString()}）`;
  if (side === "sell" && price < min) return `公司賣單的限價不能低於公允價的 ${Math.round((1 - CORP_BOOK.fairBandPct) * 100)}%（公允價 ${fair.toLocaleString()}，下限 ${min.toLocaleString()}）`;
  return null;
}

/** 視窗內還能再買多少股款（金額，不含手續費）；已用額度含還掛著的買單 */
export function corpBookDailyRoom(funds: number, usedInWindow: number): number {
  return Math.max(0, Math.floor(Math.max(0, funds) * CORP_BOOK.dailyPct) - Math.max(0, usedInWindow));
}

/** 超過額度時給玩家看的說明 */
export function corpBookDailyBlocker(funds: number, usedInWindow: number, want: number): string | null {
  const room = corpBookDailyRoom(funds, usedInWindow);
  if (want <= room) return null;
  return `玩家集團的股份每個遊戲日最多買公司現金的 ${Math.round(CORP_BOOK.dailyPct * 100)}%（還能買 ${money(room)}）`;
}

/** 持股市價的保守價：成交價與公允價取小（都沒有就 0）。估值用，避免用拉抬成交價墊高自己的估值 */
export function conservativePrice(last: number | null | undefined, fair: number): number {
  const xs = [last ?? 0, fair].filter((x) => x > 0);
  return xs.length === 0 ? 0 : Math.min(...xs);
}

/**
 * 買進之後會不會形成互相（或繞一圈）持股：從 target 沿著「持有」往下走，走得到 buyer 就是環。
 * holdsOf(m)＝m 目前持有哪些集團（編號）。已走過的不重複走。
 */
export function wouldCycle(holdsOf: (mallId: number) => readonly number[], buyer: number, target: number): boolean {
  const seen = new Set<number>([target]);
  const stack = [target];
  while (stack.length > 0) {
    const m = stack.pop()!;
    for (const next of holdsOf(m)) {
      if (next === buyer) return true;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

export interface CorpBookTargetFacts {
  buyer: number;
  target: number;
  /** 兩座商場是不是關係企業（成員重疊、離開紀錄、≥ 20% 股東） */
  related: boolean;
  /** 買進會不會形成環（wouldCycle） */
  cyclic: boolean;
}

/** 這個公司能不能買這個集團（對象層級的限制）；可以回 null */
export function corpBookTargetBlocker(f: CorpBookTargetFacts): string | null {
  if (f.buyer === f.target) return "不能用公司資金買自己集團的股份（要回購請走股權頁的回購）";
  if (f.related) return "關係企業之間不能互相買賣股份";
  if (f.cyclic) return "對方（或對方持有的集團）已經持有你的股份，不能形成互相持股";
  return null;
}

/** 玩家集團股份的股利：公司股東那一份（不當場扣稅，益金不算入的比例由呼叫端用 dividendExemptRatio 算） */
export const corpDividendGross = (amount: number, shares: number, total: number): number => Math.max(0, Math.floor((amount * shares) / total));
