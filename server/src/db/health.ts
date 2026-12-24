import type { Db } from "./db";

export interface DbHealth {
  /** 上次檢查時間（毫秒） */
  at: number;
  ok: boolean;
  /** 壞掉時的前幾條訊息 */
  problems: string[];
}

/** 資料庫結構檢查（SQLite quick_check）。結果只放記憶體：資料庫壞了也讀得到 */
export function checkDb(db: Db, now: number): DbHealth {
  let problems: string[];
  try {
    problems = (db.prepare("PRAGMA quick_check(10)").all() as { quick_check: string }[]).map((r) => r.quick_check).filter((x) => x !== "ok");
  } catch (e) {
    problems = [e instanceof Error ? e.message : String(e)];
  }
  if (problems.length) console.error("[db] 資料庫檢查失敗（先停服務、備份，再用 scripts/db-recover.mjs）：", problems.join(" / ").slice(0, 800));
  return { at: now, ok: !problems.length, problems: problems.map((p) => p.slice(0, 200)) };
}
