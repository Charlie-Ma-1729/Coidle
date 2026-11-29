// energy 新增的虛構企業（co:）。規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一。
// 這個檔案歸「energy」那個子對話所有；entities.ts 會自動併入，並由 entities.test.ts 的 validateRegistry 檢查。
// 第一期只登記設備廠牌（9 家，對應 docs/venture-energy.md B2）；買家、電網、燃料供應等隨之後的期數再補。
import type { WorldEntity } from "../entities";

const co = (id: string, name: string, blurb: string, sector: string, kin: WorldEntity["kin"], roles: WorldEntity["roles"] = ["equipmentMaker"]): WorldEntity => ({
  id: `co:${id}`,
  kind: "company",
  name,
  blurb,
  sector,
  kin,
  roles,
});

export const ENERGY_COMPANIES: WorldEntity[] = [
  co("yoen_solar", "陽炎ソーラー", "東海セミコン旗下的太陽能子公司，把半導體製程轉用在單結晶面板上，效率高、價格也高。", "太陽能面板", [{ rel: "subsidiaryOf", to: "g:tokai_semi" }]),
  co("mirai_panel", "ミライパネル", "三津橋商事進口代理的平價面板品牌，便宜，但劣化比別人快。", "太陽能面板", [{ rel: "supplierOf", to: "g:mitsuhashi_trading" }]),
  co("seiten_kogyo", "晴天工業", "南部製鉄旗下的架台與面板整合廠，規格均衡、最不容易出錯的選擇。", "太陽能面板", [{ rel: "subsidiaryOf", to: "g:nanbu_steel" }]),
  co("souran_wind", "蒼嵐ウィンド", "黒潮ロボティクス的控制系統與南部製鉄的塔架合資成立的風機廠，主打大型高風況機。", "風力機組", [{ rel: "affiliate", to: "g:kuroshio_robotics" }, { rel: "affiliate", to: "g:nanbu_steel" }]),
  co("kazamidori_heavy", "風見鶏重工", "海洋シッピング造船廠轉型出來的風機廠，專做在低風速也能轉的機型。", "風力機組", [{ rel: "subsidiaryOf", to: "g:kaiyo_shipping" }]),
  co("volt_cube", "ボルトキューブ", "信濃モーターズ車用電池轉用的蓄電部門，貨櫃型蓄電便宜，但壽命短。", "蓄電池", [{ rel: "subsidiaryOf", to: "g:shinano_motors" }]),
  co("suisei_cell", "彗星セル", "北斗化学旗下的電池廠，電解液自己做，貴但耐用、效率高。", "蓄電池", [{ rel: "subsidiaryOf", to: "g:hokuto_chem" }]),
  co("suisha_koubou", "水車の里工房", "與鷹ノ巣建設長期合作的水車與引水管工房，小水力設備的老字號。", "小水力", [{ rel: "supplierOf", to: "g:takanosu_const" }]),
  co("chimyaku_techno", "地脈テクノ", "鷹ノ巣建設的鑽井子公司，擅長還原井，能減少地熱井結垢。", "地熱", [{ rel: "subsidiaryOf", to: "g:takanosu_const" }]),
  co("akatsuki_dc", "暁光データセンター", "灯台ソフト旗下的資料中心，二十四小時不停機，想用長約買綠電。", "資料中心", [{ rel: "subsidiaryOf", to: "g:todai_soft" }, { rel: "customerOf", to: "g:tsubame_tel" }], ["powerBuyer"]),
  co("shirasagi_univ", "白鷺大学", "與白鷺製薬有產學合作的私立大學，日間用電、付款穩，願意簽低價長約。", "大學", [{ rel: "affiliate", to: "g:shirasagi_pharma" }], ["powerBuyer"]),
];
