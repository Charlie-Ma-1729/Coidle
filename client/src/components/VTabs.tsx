import { signal } from "@preact/signals";
import { createContext, type ComponentChildren } from "preact";
import { useContext } from "preact/hooks";

/** 事業頁分頁：實景在第一頁，報表、設定分到其他頁，不再一長條往下捲 */
export const VENTURE_TABS: Record<string, [string, string][]> = {
  keiba: [["map", "🏇 場內"], ["stand", "🪑 看台"], ["stable", "🐴 廄舍"], ["farm", "🌾 牧場"], ["food", "🍱 美食"], ["park", "🚌 停車"], ["sum", "📊 總覽"]],
  staffing: [["map", "🏫 街景"], ["ops", "🧑‍🏫 規模報價"], ["sum", "📊 總覽"]],
  talent: [["map", "🎤 實景"], ["people", "🌟 藝人"], ["jobs", "📋 案子"], ["office", "🏢 經營"], ["sum", "📊 總覽"]],
  food: [["map", "🍱 街景"], ["ops", "📊 營運"], ["brand", "🔬 品牌研發"], ["sales", "🍜 展店通路"], ["sum", "🏭 設施總覽"]],
  pharma: [["map", "💊 街景"], ["market", "📦 備貨市場"], ["build", "🏪 設施"], ["rnd", "🧪 研發"], ["sum", "📊 總覽"]],
  tech: [["map", "📱 街景"], ["ops", "📊 營運"], ["build", "🏭 設施"], ["data", "📡 通信數據"], ["sum", "📊 總覽"]],
  finance: [["map", "🏦 街景"], ["ops", "📊 報表"], ["card", "💳 點數卡"], ["ins", "🛡️ 保險"], ["lend", "🤝 放款證券"], ["sum", "📊 總覽"]],
  estate: [["geo", "🗾 地圖"], ["map", "🏙️ 街景"], ["lots", "📐 地塊"], ["sum", "📊 總覽"]],
  rail: [["geo", "🗺️ 路線圖"], ["map", "🚃 實景"], ["ops", "🏗️ 工程營運"], ["link", "🤝 協同"], ["sum", "📊 總覽"]],
  ads: [["map", "📺 街景"], ["sched", "🗓️ 檔期表"], ["grow", "🌱 成長目標"], ["report", "📋 案件合約"], ["sum", "📊 總覽"]],
  energy: [["map", "⚡ 電廠"], ["ops", "🌱 營運成長"], ["report", "📋 場址合約"], ["sum", "📊 總覽"]],
  hotel: [["map", "🏨 館內"], ["revenue", "📈 收益預約"], ["ops", "♨️ 溫泉餐飲員工"], ["growth", "🏯 旅館格"], ["geo", "🗾 選址"], ["sum", "📊 總覽"]],
  logistics: [["geo", "🗾 地圖"], ["room", "🏭 調度室"], ["board", "📋 貨單板"], ["fleet", "🚚 車隊"], ["wh", "📦 倉庫"], ["routes", "🗺️ 路線"], ["crew", "👷 排班保險"], ["growth", "🌱 成長"], ["sum", "📊 總覽"]],
};

const active = signal<Record<string, string>>({});
const Current = createContext("");

/** 目前選的分頁（沒選過＝第一頁） */
export const vtabOf = (vkey: string, tabs: [string, string][]): string => tabs.find((t) => t[0] === active.value[vkey])?.[0] ?? tabs[0]![0];
export const setVTab = (vkey: string, id: string): void => void (active.value = { ...active.value, [vkey]: id });

export function VTabs(props: { vkey: string; tabs?: [string, string][]; bar?: boolean; children: ComponentChildren }) {
  const tabs = props.tabs;
  if (!tabs) return <>{props.children}</>;
  const cur = vtabOf(props.vkey, tabs);
  return (
    <Current.Provider value={cur}>
      {props.bar !== false && <div class="vtabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={cur === id} class={`btn btn-sm ${cur === id ? "btn-primary" : "btn-ghost"}`} onClick={() => setVTab(props.vkey, id)}>
            {label}
          </button>
        ))}
      </div>}
      {props.children}
    </Current.Provider>
  );
}

/** 目前的分頁（沒有分頁列時是空字串） */
export const useVTab = () => useContext(Current);

/** 只在指定分頁顯示；沒有分頁列時一律顯示 */
export function VTab(props: { id: string; children: ComponentChildren }) {
  const cur = useContext(Current);
  return !cur || cur === props.id ? <>{props.children}</> : null;
}
