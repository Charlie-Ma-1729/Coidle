import { TICKS_PER_DAY, type MallState } from "@coidle/shared";

// 資金流水：把「資金一次變多少、為什麼」記下來，給管理室看逐筆收支。
// 純旁路：只讀 s.funds 的差額、只寫 s.flows，不影響模擬結果（決定性不變）。
// 伺服器存檔時把 s.flows 搬進資料庫並清空；暫存最多 FLOW_CAP 筆，防止搬運失敗時無限增長。

const FLOW_CAP = 400;
const MERGE_LOOKBACK = 24;

/** 記一筆。同一天、同類別、沒有備註的會合併成一筆（每 tick 都在動的設施營運之類） */
export function logFlow(s: MallState, k: string, a: number, opt: { note?: string; by?: string; merge?: boolean } = {}): void {
  if (!Number.isFinite(a) || Math.abs(a) < 1) return;
  const list = (s.flows ??= []);
  const day = Math.floor(s.tick / TICKS_PER_DAY);
  if (opt.merge !== false && !opt.note) {
    for (let i = list.length - 1; i >= 0 && i >= list.length - MERGE_LOOKBACK; i--) {
      const e = list[i]!;
      if (Math.floor(e.t / TICKS_PER_DAY) < day) break;
      if (e.k === k && !e.note) {
        e.a += a;
        e.n = (e.n ?? 1) + 1;
        return;
      }
    }
  }
  list.push({ t: s.tick, k, a: Math.round(a), ...(opt.note ? { note: opt.note } : {}), ...(opt.by ? { by: opt.by } : {}) });
  if (list.length > FLOW_CAP) list.splice(0, list.length - FLOW_CAP);
}

/** 執行 fn，把這段期間資金的淨變動記成一筆 */
export function tracked<T>(s: MallState, k: string, fn: () => T): T {
  const before = s.funds;
  const r = fn();
  logFlow(s, k, s.funds - before);
  return r;
}
