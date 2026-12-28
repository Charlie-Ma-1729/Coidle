// 深度事業地基（server 端，見 docs/venture-deep-framework.md）。每個事業一個檔案（logistics／ads／hotel／energy），
// 在這裡登記一行就接上通用事業框架；各子對話只改自己的檔案，不用碰 ventureKit.ts、commands.ts、mallService.ts。
import type { GCtx, GDay, GState, MallState } from "@coidle/shared";
import { adsSim } from "./ads";
import { energySim } from "./energy";
import { hotelSim } from "./hotel";
import { logisticsSim } from "./logistics";
import { railSim } from "./rail";
import { estateSim } from "./estate";
import { talentSim } from "./talent";
import { pharmaSim } from "./pharma";
import { techSim } from "./tech";
import { foodSim } from "./food";
import { financeSim } from "./finance";
import { keibaSim } from "./keiba";
import { sportsSim } from "./sports";

type Err = string | null;

export interface DeepSim {
  /**
   * 開辦時初始化深度狀態（`v.deep ??= {}` 之後存到 `v.deep[kind]`）。
   * 舊事業沒有深度狀態時，daily／act 要能用「沒有」當預設（`?? 預設值`），不能假設 init 跑過（熱更新）。
   */
  init?: (s: MallState, v: GState, key: string, day: number) => void;
  /**
   * 每日深度模擬：在 spec.day 算出 base 之後、入帳之前呼叫。
   * 可以回傳改過的 GDay（營收、成本、指標），也可以改 v 與 s 的狀態；用錢要走 wallet（`./wallet` 的 credit／pay），
   * 要記帳就加到 s.today，不要直接動 s.funds。必須是決定性的（同 seed、同 day 同結果）。
   */
  daily?: (s: MallState, v: GState, key: string, c: GCtx, base: GDay) => GDay;
  /** 處理 `ventureAct` 指令（action 已經通過 shared 的 DEEP 登記檢查）；回傳錯誤字串或 null */
  act?: (s: MallState, v: GState, key: string, action: string, args: Record<string, unknown>, day: number) => Err;
}

export const DEEP_SIM: Record<string, DeepSim> = {
  logistics: logisticsSim,
  ads: adsSim,
  hotel: hotelSim,
  energy: energySim,
  rail: railSim,
  estate: estateSim,
  talent: talentSim,
  pharma: pharmaSim,
  tech: techSim,
  food: foodSim,
  finance: financeSim,
  keiba: keibaSim,
  baseball: sportsSim,
  soccer: sportsSim,
};
