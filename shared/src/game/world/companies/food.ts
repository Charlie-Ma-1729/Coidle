// food（外食・食品）新增的虛構企業（co:）：掛在 5 檔相關股票（朝霧フーズ、清流ビバレッジ、食卓亭グループ、日向リテール、白苑百貨店）底下。
// 規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一；品牌全虛構。
import type { WorldEntity } from "../entities";

export const FOOD_COMPANIES: WorldEntity[] = [
  { id: "co:uzushio_reito", kind: "company", name: "渦潮冷凍加工", blurb: "朝霧フーズ的冷凍炸物代工廠，年末禮盒的訂單集中在十一月，產線全開也趕不完。", sector: "食品加工", hq: "hyogo", sites: ["hyogo", "osaka"], kin: [{ rel: "supplierOf", to: "g:asagiri_foods" }], roles: [] },
  { id: "co:minamo_water", kind: "company", name: "水面ミネラル", blurb: "清流ビバレッジ的水源地與裝瓶廠，夏天一熱，礦泉水的卡車一天跑三趟。", sector: "飲料製造", hq: "nara", sites: ["nara", "wakayama"], kin: [{ rel: "subsidiaryOf", to: "g:seiryu_beverage" }], roles: [] },
  { id: "co:kuriya_central", kind: "company", name: "厨房センター栗屋", blurb: "食卓亭グループ的中央廚房，把半成品送到各站分店，供貨一斷，分店就掛出售完牌。", sector: "中央廚房", hq: "osaka", sites: ["osaka", "kyoto", "hyogo"], kin: [{ rel: "subsidiaryOf", to: "g:shokutakutei" }], roles: [] },
  { id: "co:tsukimi_bento", kind: "company", name: "月見弁当", blurb: "車站便當的連鎖對手，和食卓亭グループ搶通勤客，發薪日前後的促銷最兇。", sector: "外食連鎖", hq: "osaka", sites: ["osaka", "kyoto"], kin: [{ rel: "rivalOf", to: "g:shokutakutei" }], roles: [] },
  { id: "co:nagomi_farm", kind: "company", name: "和み農産", blurb: "日向リテール超市的契約產地，產地越近，原料越便宜，但颱風季節要靠備貨撐。", sector: "農產", hq: "wakayama", sites: ["wakayama", "nara"], kin: [{ rel: "supplierOf", to: "g:hinata_retail" }], roles: [] },
  { id: "co:shirabe_gift", kind: "company", name: "調ギフトサービス", blurb: "白苑百貨店的禮盒包裝與宅配商，中元與年末兩個旺季占全年一半營收。", sector: "禮品服務", hq: "kyoto", sites: ["kyoto", "osaka"], kin: [{ rel: "supplierOf", to: "g:hakuen_dept" }], roles: [] },
];
