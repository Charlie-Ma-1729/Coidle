/**
 * 共用日本互動地圖的對外介面（props）。三個事業（物流、飯店溫泉、電力）都只靠資料驅動，不用改元件。
 * 座標一律是「真實經緯度」；沖繩插圖的平移由元件內部處理。
 */
import type { GeoGroup, GeoView, PrefId } from "@coidle/shared";

export type { GeoGroup, GeoView, PrefId };

/** 色彩：0xRRGGBB 整數或 "#rrggbb" 字串 */
export type GeoColor = number | string;

/** 圖釘與移動物件可以用的圖示（向量繪製，不用圖檔） */
export type GeoIcon =
  | "dot" | "truck" | "bolt" | "plant" | "hotel" | "onsen" | "warehouse" | "port"
  | "flag" | "star" | "house" | "alert" | "drill" | "sun" | "wind" | "ship" | "plane" | "box" | "train" | "station";

export interface GeoPin {
  id: string;
  lon: number;
  lat: number;
  icon?: GeoIcon;
  color?: GeoColor;
  /** 圖釘旁的文字（縣內擁擠時依 priority 取捨） */
  label?: string;
  /** 小字（例如「滿載 82%」） */
  sub?: string;
  /** 大小倍率，預設 1（0.6–2.5） */
  size?: number;
  /** 持續閃爍警示 */
  alert?: "warn" | "danger";
  /** 值變了就放一圈脈衝（事件發生時改這個，例如事件序號） */
  pulse?: string | number;
  /** 0–1：圖釘外圍的進度環（容量、稼動率） */
  ring?: number;
  /** 灰掉（未啟用、規劃中） */
  dim?: boolean;
  /** 標籤優先序，數字大的先保留；預設 0 */
  priority?: number;
  /** 不管多擠都顯示標籤 */
  labelAlways?: boolean;
}

export type GeoLinkState = "ok" | "warn" | "danger" | "idle";
export type GeoEnd = string | { lon: number; lat: number };

export interface GeoLink {
  id: string;
  /** 圖釘 id 或經緯度 */
  from: GeoEnd;
  to: GeoEnd;
  /** 0–1：流量（決定線粗與移動物件數量）。預設 0.3 */
  flow?: number;
  state?: GeoLinkState;
  /** 覆蓋狀態色 */
  color?: GeoColor;
  /** 線上跑的東西；預設 dot。truck＝貨車、bolt＝電流 */
  mover?: GeoIcon;
  /** 移動速度倍率，預設 1；0＝不動 */
  speed?: number;
  /** 雙向（移動物件往返） */
  both?: boolean;
  /** 弧度（-1~1，預設自動依距離微彎） */
  curve?: number;
  dashed?: boolean;
  label?: string;
  priority?: number;
}

/** 圓形範圍：半徑用公里（例如停電影響範圍、物流配送圈） */
export interface GeoCircle {
  id: string;
  lon: number;
  lat: number;
  radiusKm: number;
  color?: GeoColor;
  alpha?: number;
  dashed?: boolean;
  label?: string;
}

/** 區塊（縣／地方／電力管內，看 groupBy）的樣式 */
export interface GeoRegionStyle {
  fill?: GeoColor;
  alpha?: number;
  /** 邊框高亮 */
  outline?: GeoColor;
  /** 覆蓋預設的區塊名稱 */
  label?: string;
  /** 名稱底下的小字（例如「−120MW」）；有資料層時很好用 */
  sub?: string;
  /** 灰掉 */
  dim?: boolean;
}

export type GeoScaleName = "shortage" | "heat" | "seq" | "occupancy";
export interface GeoColorStop {
  t: number;
  color: number;
}

/** 資料層上色（choropleth）：values 的 key 是 groupBy 對應的 id */
export interface GeoChoropleth {
  values: Record<string, number>;
  /** 色階名稱或自訂色階；shortage：0＝過剩（藍）、0.5＝平衡、1＝缺電（紅） */
  scale?: GeoScaleName | GeoColorStop[];
  /** 預設取 values 的最小與最大 */
  domain?: [number, number];
  /** 圖例；沒給就不顯示圖例 */
  legend?: { title: string; lo?: string; hi?: string; mid?: string };
  /** 區塊底下顯示數值文字的格式（沒給就不顯示） */
  format?: (v: number, id: string) => string;
}

export interface GeoLayers {
  /** 縣界線（預設 true） */
  borders?: boolean;
  /** 海岸光暈（預設 true） */
  coast?: boolean;
  /** 經緯網格（預設 true，很淡） */
  graticule?: boolean;
  /** 區塊名稱：auto＝依縮放；true／false 強制 */
  regionLabels?: "auto" | boolean;
  /** 縣名（groupBy 不是縣時，放大到夠大才顯示）：auto／true／false */
  prefLabels?: "auto" | boolean;
  /** 50Hz／60Hz 分界線（電力用，預設 false） */
  freqLine?: boolean;
  /** 圖釘、連線、圓圈整層開關（預設 true） */
  pins?: boolean;
  links?: boolean;
  circles?: boolean;
  /** 沖繩插圖外框（預設 true） */
  okinawaFrame?: boolean;
}

export type GeoViewSpec = "japan" | "kinki" | { prefs: PrefId[] } | GeoView;

export type GeoWeatherKind = "clear" | "cloud" | "rain" | "snow";

/** 選取／懸停／點擊的對象 */
export type GeoHit =
  | { kind: "pin"; id: string }
  | { kind: "link"; id: string }
  | { kind: "circle"; id: string }
  | { kind: "region"; group: GeoGroup; id: string; pref: PrefId }
  | { kind: "sea"; lon: number; lat: number };

export interface GeoMapProps {
  /** 自訂陸地（[經度, 緯度] 外環）：給了就畫它、不畫日本的縣、鐵路與城市。座標要落在日本地圖範圍內 */
  land?: [number, number][][];
  /** 區塊的粒度：prefecture（預設）、region（八大地方）、power（電力管內） */
  groupBy?: GeoGroup;
  /** 各區塊樣式，key 是 groupBy 對應的 id */
  regions?: Record<string, GeoRegionStyle>;
  choropleth?: GeoChoropleth;
  pins?: GeoPin[];
  links?: GeoLink[];
  circles?: GeoCircle[];
  layers?: GeoLayers;
  /** 視角；值變了就平滑移過去，使用者自己拖曳縮放後不會被打斷 */
  view?: GeoViewSpec;
  /** 使用者拖曳／縮放結束時回報目前視角 */
  onViewChange?: (view: GeoView) => void;
  /** 選取（會畫高亮）。沒給就用內部的選取狀態 */
  selected?: GeoHit | null;
  onPick?: (hit: GeoHit) => void;
  onHover?: (hit: GeoHit | null) => void;
  /** 懸停提示文字（回傳 null＝不顯示）；預設只顯示圖釘／區塊名稱 */
  tooltip?: (hit: GeoHit) => string | null;
  /** 遊戲分鐘（0–1440），給日夜色調；沒給＝白天 */
  minute?: number;
  weather?: GeoWeatherKind;
  /** 天氣強度 0–1，預設 0.6 */
  weatherIntensity?: number;
  /** 滾輪縮放：ctrl（預設，要按 Ctrl／⌘ 才縮放，否則頁面正常捲動並提示）、always、off */
  wheelZoom?: "ctrl" | "always" | "off";
  /** 手機單指拖曳：auto（預設，未放大時讓頁面捲動、放大後平移）、always（永遠由地圖接管） */
  touchPan?: "auto" | "always";
  /** 預設 true：顯示縮放按鈕與視角切換 */
  controls?: boolean | { japan?: boolean; kinki?: boolean; /** 關東／中部／九州與東京／大阪的快速視角（預設 true） */ more?: boolean };
  /** 時間流速倍率（動畫用），預設 1；0＝凍結 */
  flow?: number;
  /** 地圖高度（CSS），預設 100%（由外層決定） */
  class?: string;
  ariaLabel?: string;
}

/** 物件數量上限（超過會被截掉，避免拖垮畫面） */
export const GEOMAP_CAPS = { pins: 400, links: 160, circles: 60, movers: 700, labels: 90 } as const;
