// energy 的深度模擬（server 端）。設計見 docs/venture-energy.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「energy」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫；act 處理 ventureAct 指令。
// 有深度狀態（v.deep.energy）的實例走逐小時模擬，沒有的（舊事業）維持原本的 spec.day 結果。
import { homePrefOf, type GCtx, type GDay, type GState, type MallState } from "@coidle/shared";
import { energyDaily, initEnergyDeep, siteApply, unitBuild, gridApply, setRoute, setDispatch, unitSell, ppaSign, bidSet, certSell, certRetire, setSupply, rankUp, setDest, researchStart, maintDo, localDeal, hedgeOpen, hedgeClose, capBid, eventPick, type EnergyEnv } from "../../../../shared/src/game/deep/energyCore";
import type { EnergyDeep } from "../../../../shared/src/game/deep/energyTypes";
import type { DeepSim } from "./index";
import { credit, pay, walletOf } from "../wallet";

/**
 * 世界鹽：全服相同、玩家看不到（用來讓價格的 ±6% 誤差 ε 沒辦法由 client 預測）。
 * 正式環境應該由伺服器第一次啟動時隨機產生並存進 DB（需要框架提供，見 docs/venture-energy.md「第一期交接」）；
 * 在那之前用環境變數 COIDLE_ENERGY_SALT，沒設定就用固定值（只有測試與開發用）。
 */
let saltOverride: number | undefined;
export const setEnergySalt = (n: number | undefined): void => {
  saltOverride = n;
};
export function energySalt(): number {
  if (saltOverride !== undefined) return saltOverride;
  const raw = process.env.COIDLE_ENERGY_SALT;
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n >>> 0 : 0x5eed1234;
}

export const energyOf = (v: GState): EnergyDeep | undefined => v.deep?.energy as EnergyDeep | undefined;

function envOf(s: MallState, v: GState): EnergyEnv {
  return { seed: s.seed, salt: energySalt(), cash: () => walletOf(s, v), pay: (n) => pay(s, v, n), credit: (n) => credit(s, v, n), level: () => s.level };
}

export const energySim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.energy = initEnergyDeep();
    (v.deep.energy as EnergyDeep).home = homePrefOf(_s.site);
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const e = energyOf(v);
    if (!e) return base; // 舊事業：沒有深度狀態，維持原本的規格結算
    e.home = homePrefOf(s.site);
    const env = envOf(s, v);
    const d = energyDaily(e, env, c.day);
    return {
      day: c.day,
      revenue: Math.round(d.revenue),
      cost: Math.round(d.cashCost + d.depr),
      noncash: Math.round(d.depr), // 折舊算費用與稅，但不從事業現金扣
      m: { gen: Math.round(d.genTotal), spot: Math.round(d.spotAvg * 10) / 10, sun: Math.round(d.cf * 100) / 100, locked: 0, capture: Math.round(d.captureAvg * 10) / 10, curtailed: Math.round(d.curtailed), depr: Math.round(d.depr) },
    };
  },
  act(s, v, _key, action, args, day) {
    const e = energyOf(v);
    if (!e) return "這個事業還沒有電力深度（舊事業不支援）";
    e.home = homePrefOf(s.site);
    const env = envOf(s, v);
    let err: string | null;
    switch (action) {
      case "siteApply": err = siteApply(e, env, args, day); break;
      case "unitBuild": err = unitBuild(e, env, args, day); break;
      case "gridApply": err = gridApply(e, env, args, day); break;
      case "setRoute": err = setRoute(e, args, day); break;
      case "setDispatch": err = setDispatch(e, args); break;
      case "unitSell": err = unitSell(e, env, args); break;
      case "ppaSign": err = ppaSign(e, args, day); break;
      case "bidSet": err = bidSet(e, args); break;
      case "certSell": err = certSell(e, env, args, day); break;
      case "certRetire": err = certRetire(e); break;
      case "setSupply": err = setSupply(e, args); break;
      case "setDest": err = setDest(e, args, day); break;
      case "rankUp": err = rankUp(e, env, day); break;
      case "researchStart": err = researchStart(e, env, args, day); break;
      case "maintDo": err = maintDo(e, env, args, day); break;
      case "localDeal": err = localDeal(e, env, args, day); break;
      case "hedgeOpen": err = hedgeOpen(e, env, args, day); break;
      case "hedgeClose": err = hedgeClose(e, env, args, day); break;
      case "capBid": err = capBid(e, env, args, day); break;
      case "eventPick": err = eventPick(e, env, args, day); break;
      default: err = "沒有這個動作";
    }
    return err;
  },
};
