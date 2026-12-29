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
import { SportsScene } from "./sports/SportsScene";

export interface DeepSceneProps {
  s: PublicMallState;
  spec: VentureSpec;
  v: GState;
  /** 實例鍵（hotel、hotel#2…）；送指令的 kind 就是它 */
  vkey: string;
  /** 整頁畫面的事業（藝人）用：收支、規模、事件等共用卡片收在畫面裡；有 onBack 就佔滿全螢幕 */
  common?: import("preact").ComponentChildren;
  /** 藝人：報價與專攻（放「經營」）、公關危機處理（放社長室） */
  manage?: import("preact").ComponentChildren;
  special?: import("preact").ComponentChildren;
  /** 政府標案（自己一頁的場景，從功能列的「標案」打開） */
  tender?: import("preact").ComponentChildren;
  onBack?: () => void;
}

/** 主畫面就是場景、自己管版面的事業 */
export const GAME_KINDS = new Set(["talent", "food", "pharma", "tech", "finance", "estate", "rail", "ads", "energy", "hotel", "logistics", "keiba", "baseball", "soccer"]);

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
  baseball: SportsScene,
  soccer: SportsScene,
};
