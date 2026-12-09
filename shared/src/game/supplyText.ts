// 事件文字裡的供應商代稱：寫成 {供應商:meat}、{對手:meat}，出現時換成玩家實際在用的那一家（與它的同業對手），
// 這樣玩家看得出到底是哪一家出狀況，不會只看到「你的肉品供應商」。純函式，伺服器與畫面共用。
import { SUPPLIERS, chosenSupplier, supplierState } from "./supply";
import { SUPPLY_FAMILIES } from "./supply";
import type { MallState, SupplyFamily } from "./types";

const TOKEN = /\{(供應商|對手):([a-z_]+)\}/g;

/** 這個貨品家族裡、不是主力的「老對手」供應商（優先挑已認識的；沒有就挑第一家同族的） */
export function rivalSupplier(s: Pick<MallState, "supply">, family: SupplyFamily): string | null {
  const main = chosenSupplier(s, family);
  const others = SUPPLIERS.filter((d) => d.family === family && d.id !== main?.def.id);
  const known = others.find((d) => supplierState(s, d.id)?.discovered);
  return (known ?? others[0])?.name ?? null;
}

/** 把代稱換成實際供應商名；沒有代稱就原樣回傳 */
export function fillSupplyText(text: string, s: Pick<MallState, "supply">): string {
  if (!text.includes("{")) return text;
  return text.replace(TOKEN, (_m, kind: string, fam: string) => {
    const family = fam as SupplyFamily;
    const label = SUPPLY_FAMILIES[family]?.name ?? "供應商";
    if (kind === "供應商") {
      const c = chosenSupplier(s, family);
      return c ? `「${c.def.name}」` : `${label}供應商`;
    }
    const r = rivalSupplier(s, family);
    return r ? `「${r}」` : "同業的老對手";
  });
}
