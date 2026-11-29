// 世界鹽的持久化（框架）：伺服器第一次啟動時隨機產生、存進 DB 的 meta，之後每次啟動都讀同一個，
// 全服共用、玩家看不到；電力的價格誤差 ε 靠它讓 client 沒辦法預測（見 docs/venture-energy.md）。
import { randomInt } from "node:crypto";
import { setEnergySalt } from "./energy";

export interface MetaStore {
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
}

const KEY = "energy_world_salt";

/** 讀（沒有就產生並保存）世界鹽，並套用到電力模組；環境變數 COIDLE_ENERGY_SALT 有設時優先（只給測試與開發用） */
export function ensureWorldSalt(store: MetaStore): number {
  const fromEnv = process.env.COIDLE_ENERGY_SALT ? Number.parseInt(process.env.COIDLE_ENERGY_SALT, 10) : NaN;
  if (Number.isFinite(fromEnv)) return fromEnv >>> 0;
  let n = Number(store.getMeta(KEY));
  if (!Number.isInteger(n) || n <= 0) {
    n = randomInt(1, 2 ** 31);
    store.setMeta(KEY, String(n));
  }
  setEnergySalt(n >>> 0);
  return n >>> 0;
}
