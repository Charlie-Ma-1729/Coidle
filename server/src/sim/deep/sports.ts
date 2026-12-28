// 職業運動事業的結算：聯賽服務把收支放進 inbox，每天併進事業的營收與成本。動作的花費由服務算好（args._cost）。
import { pay, walletOf } from "../wallet";
import { yenText } from "@coidle/shared";
import type { DeepSim } from "./index";

export interface SportsBox {
  inbox?: { rev: number; cost: number };
}

export const sportsSim: DeepSim = {
  daily: (_s, v, key, _c, base) => {
    const box = v.deep?.[key.split("#")[0]!] as SportsBox | undefined;
    if (!box?.inbox) return base;
    const { rev, cost } = box.inbox;
    delete box.inbox;
    return { ...base, revenue: base.revenue + rev, cost: base.cost + cost };
  },
  act: (s, v, _key, _action, args) => {
    const cost = Number(args._cost ?? 0);
    if (!(cost >= 0)) return "金額不對";
    if (cost > 0) {
      if (walletOf(s, v) < cost) return `事業資金不足（要 ${yenText(cost)}）`;
      pay(s, v, cost);
    }
    return null;
  },
};
