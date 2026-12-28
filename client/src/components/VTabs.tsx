import { signal } from "@preact/signals";
import { createContext, type ComponentChildren } from "preact";
import { useContext } from "preact/hooks";

/** 事業頁分頁：實景在第一頁，報表、設定分到其他頁，不再一長條往下捲 */
export const VENTURE_TABS: Record<string, [string, string][]> = {
  keiba: [["map", "🏇 場內"], ["stand", "🪑 看台"], ["stable", "🐴 廄舍"], ["farm", "🌾 牧場"], ["food", "🍱 美食"], ["park", "🚌 停車"], ["sum", "📊 總覽"]],
  baseball: [["game", "⚾ 轉播"], ["team", "👥 球員"], ["market", "📝 補強"], ["park", "🏟️ 球場"], ["food", "🍱 攤商"], ["league", "🏆 聯盟"], ["sum", "📊 總覽"]],
  soccer: [["game", "⚽ 轉播"], ["team", "👥 球員"], ["market", "📝 補強"], ["park", "🏟️ 球場"], ["food", "🍱 攤商"], ["league", "🏆 聯賽"], ["sum", "📊 總覽"]],
  staffing: [["class", "🏫 補習教室"], ["disp", "🧑‍💼 派遣人員"], ["ops", "📊 營運室"], ["boss", "👔 社長室"], ["sum", "📊 總覽"]],
  talent: [["map", "🎤 實景"], ["people", "🌟 藝人"], ["jobs", "📋 案子"], ["office", "🏢 經營"], ["sum", "📊 總覽"]],
  food: [["plant", "🏭 中央廚房"], ["brand", "🔬 品牌研發"], ["shelf", "🛒 超市櫃位"], ["sales", "🍜 外食分店"], ["ops", "📊 營運室"], ["boss", "👔 社長室"], ["sum", "📊 總覽"]],
  pharma: [["store", "🏪 藥妝店"], ["clinic", "🩺 診所"], ["depot", "📦 倉庫備貨"], ["rnd", "🧪 製藥研發"], ["market", "📡 市場情報"], ["boss", "👔 社長室"], ["sum", "📊 總覽"]],
  tech: [["fc", "🏭 物流中心"], ["locker", "🔒 取貨櫃"], ["pay", "💳 支付據點"], ["data", "📡 基地台機房"], ["agency", "🌐 品牌代理"], ["ops", "📊 營運室"], ["boss", "👔 社長室"], ["sum", "📊 總覽"]],
  finance: [["branch", "🏦 分行櫃台"], ["reserve", "🔒 金庫準備金"], ["card", "💳 發卡中心"], ["ins", "🛡️ 保險公司"], ["lend", "🤝 放款部"], ["broker", "📈 證券營業所"], ["boss", "👔 社長室"], ["sum", "📊 總覽"]],
  estate: [["geo", "🗾 地圖"], ["map", "🏙️ 街景"], ["lots", "📐 地塊"], ["renew", "🏗️ 都更"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
  rail: [["geo", "🗺️ 路線圖"], ["map", "🚃 實景"], ["ops", "🏗️ 工程營運"], ["link", "🤝 協同"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
  ads: [["map", "📺 街景"], ["sched", "🗓️ 檔期表"], ["grow", "🌱 成長目標"], ["report", "📋 案件合約"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
  energy: [["map", "⚡ 電廠"], ["ops", "🌱 營運成長"], ["report", "📋 場址合約"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
  hotel: [["map", "🏨 館內"], ["revenue", "📈 收益預約"], ["ops", "♨️ 溫泉餐飲員工"], ["growth", "🏯 旅館格"], ["geo", "🗾 選址"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
  logistics: [["geo", "🗾 地圖"], ["room", "🏭 調度室"], ["board", "📋 貨單板"], ["fleet", "🚚 車隊"], ["wh", "📦 倉庫"], ["routes", "🗺️ 路線"], ["crew", "👷 排班保險"], ["growth", "🌱 成長"], ["policy", "🧭 經營方針"], ["sum", "📊 總覽"]],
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
