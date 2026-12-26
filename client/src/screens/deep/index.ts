// 深度事業的專屬畫面登記（見 docs/venture-deep-framework.md）。事業頁會在共用面板上方放這個場景；
// 沒登記＝只有共用面板。每個事業的場景檔（Logistics／Ads／Hotel／EnergyScene.tsx）歸各自的子對話所有。
import type { ComponentType } from "preact";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { AdsScene } from "./AdsScene";
import { EnergyScene } from "./EnergyScene";
import { EstateScene } from "./EstateScene";
import { HotelScene } from "./HotelScene";
import { LogisticsScene } from "./LogisticsScene";
import { RailScene } from "./RailScene";
import { TalentScene } from "./TalentScene";
import { PharmaScene } from "./PharmaScene";
import { TechScene } from "./TechScene";
import { FoodScene } from "./FoodScene";
import { FinanceScene } from "./FinanceScene";
import { KeibaScene } from "./KeibaScene";

export interface DeepSceneProps {
  s: PublicMallState;
  spec: VentureSpec;
  v: GState;
  /** 實例鍵（hotel、hotel#2…）；送指令的 kind 就是它 */
  vkey: string;
}

export const DEEP_SCENES: Record<string, ComponentType<DeepSceneProps>> = {
  logistics: LogisticsScene,
  ads: AdsScene,
  hotel: HotelScene,
  energy: EnergyScene,
  rail: RailScene,
  estate: EstateScene,
  talent: TalentScene,
  pharma: PharmaScene,
  tech: TechScene,
  food: FoodScene,
  finance: FinanceScene,
  keiba: KeibaScene,
};
