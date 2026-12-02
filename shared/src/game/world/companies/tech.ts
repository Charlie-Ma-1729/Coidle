// tech（科技・電商支付）新增的虛構企業（co:）：掛在 5 檔相關股票（篝火ペイメント、つばめ通信、灯台ソフト、東海セミコン、黒潮ロボティクス）底下。
// 規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一；品牌全虛構。
import type { WorldEntity } from "../entities";

export const TECH_COMPANIES: WorldEntity[] = [
  { id: "co:hiyori_mobile", kind: "company", name: "ひより通信", blurb: "つばめ通信旗下的行動虛擬營運商，主打學生與銀髮族的低價方案，連假前後新辦量最大。", sector: "行動通訊", hq: "osaka", sites: ["osaka", "kyoto"], kin: [{ rel: "subsidiaryOf", to: "g:tsubame_tel" }], roles: [] },
  { id: "co:minato_tower", kind: "company", name: "港タワー施設", blurb: "つばめ通信的鐵塔與屋頂基地台出租商，海邊站的鹽害維護是它最頭痛的成本。", sector: "通信基礎設施", hq: "osaka", sites: ["osaka", "wakayama", "hyogo"], kin: [{ rel: "supplierOf", to: "g:tsubame_tel" }], roles: ["equipmentMaker"] },
  { id: "co:shiranui_pos", kind: "company", name: "不知火決済端末", blurb: "篝火ペイメント的店頭讀卡機供應商，新機型一上市，加盟店就跟著換。", sector: "支付端末", hq: "kyoto", sites: ["kyoto", "osaka"], kin: [{ rel: "supplierOf", to: "g:kagaribi_pay" }], roles: ["equipmentMaker"] },
  { id: "co:aizome_secure", kind: "company", name: "藍染セキュリティ", blurb: "灯台ソフト的資安子公司，替電商與支付業者做滲透測試與個資外洩演練。", sector: "資訊安全", hq: "osaka", sites: ["osaka"], kin: [{ rel: "subsidiaryOf", to: "g:todai_soft" }], roles: [] },
  { id: "co:hamanasu_fab", kind: "company", name: "浜梨ファブ", blurb: "東海セミコン的晶圓封裝子公司，景氣熱時產線排到半年後。", sector: "半導體封裝", hq: "nara", sites: ["nara", "osaka"], kin: [{ rel: "subsidiaryOf", to: "g:tokai_semi" }], roles: ["equipmentMaker"] },
  { id: "co:narumi_auto", kind: "company", name: "鳴海オートメーション", blurb: "黒潮ロボティクス的系統整合商，專接倉儲與商場的無人搬運與清潔機器人案。", sector: "機器人整合", hq: "hyogo", sites: ["hyogo", "osaka", "wakayama"], kin: [{ rel: "affiliate", to: "g:kuroshio_robotics" }, { rel: "customerOf", to: "g:tokai_semi" }], roles: ["equipmentMaker"] },
  { id: "co:yoitsuki_ec", kind: "company", name: "宵月マーケット", blurb: "和篝火ペイメント搶電商檔期的對手平台，雙 11 一定打補貼戰。", sector: "電商平台", hq: "osaka", sites: ["osaka", "kyoto"], kin: [{ rel: "rivalOf", to: "g:kagaribi_pay" }], roles: [] },
];
