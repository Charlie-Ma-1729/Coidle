// 深度事業地基（見 docs/venture-deep-framework.md）：每個事業各自長出深度（內容池、每日模擬、專屬動作、場景），
// 但共用同一個掛點，這樣四個事業可以平行開發、不改同一批檔案。
// 這裡是「純資料」那一層（可給 client 與 server 共用）：動作清單、對商場的額外影響。
// 有狀態的每日模擬與動作在 server/src/sim/deep/<kind>.ts；畫面在 client/src/screens/deep/<Kind>Scene.tsx。
import type { GState, MallFx } from "../ventureKit";
import { ADS_DEEP } from "./ads";
import { ENERGY_DEEP } from "./energy";
import { HOTEL_DEEP } from "./hotel";
import { LOGISTICS_DEEP } from "./logistics";
import { RAIL_DEEP } from "./rail";
import { ESTATE_DEEP } from "./estate";
import { TALENT_DEEP } from "./talent";
import { PHARMA_DEEP } from "./pharma";
import { TECH_DEEP } from "./tech";
import { FOOD_DEEP } from "./food";
import { FINANCE_DEEP } from "./finance";
import { KEIBA_DEEP } from "./keiba";
import { BASEBALL_DEEP, SOCCER_DEEP } from "./sports";

/** 職能：和 permissions.ts 的 CommandScope 對應（動作預設是日常營運 ops；牽涉資金或規模才標 fin／authority） */
export type DeepActionScope = "ops" | "fin" | "authority";

export interface DeepAction {
  /** 給畫面與通知用的名稱 */
  label: string;
  scope?: DeepActionScope;
}

export interface DeepModule {
  /** 事業種類（baseKind，例如 hotel；多開的 hotel#2 共用同一個模組） */
  kind: string;
  /** 玩家可以做的動作（`ventureAct` 指令的 action）；沒登記的 action 一律被擋 */
  actions: Record<string, DeepAction>;
  /** 有深度狀態的實例不能再用 `ventureOps` 買賣規格上的舊資產（深度版自己管資產；否則買了白花錢） */
  lockLegacyAssets?: boolean;
  /** 對商場的額外影響（疊在 spec.fx 之後，仍受 mergeFx 的上限夾限） */
  fx?: (v: GState, level: number) => MallFx;
}

export const DEEP: Record<string, DeepModule> = {};
export function registerDeep(m: DeepModule): void {
  DEEP[m.kind] = m;
}
export const deepOf = (kind: string): DeepModule | undefined => DEEP[kind];

for (const m of [LOGISTICS_DEEP, ADS_DEEP, HOTEL_DEEP, ENERGY_DEEP, RAIL_DEEP, ESTATE_DEEP, TALENT_DEEP, PHARMA_DEEP, TECH_DEEP, FOOD_DEEP, FINANCE_DEEP, KEIBA_DEEP, BASEBALL_DEEP, SOCCER_DEEP]) registerDeep(m);

/** 讀事業的深度狀態（沒有就是 undefined）；各模組自己斷言型別 */
export const deepStateOf = <T>(v: { deep?: Record<string, unknown> }, kind: string): T | undefined => v.deep?.[kind] as T | undefined;
