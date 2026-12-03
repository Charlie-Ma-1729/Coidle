// pharma（藥妝・醫療）新增的虛構企業（co:）：批發商、受託製藥廠、醫材商與藥妝連鎖對手。
// 規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一；品牌全虛構。
import type { WorldEntity } from "../entities";

export const PHARMA_COMPANIES: WorldEntity[] = [
  { id: "co:kusunoki_oroshi", kind: "company", name: "楠薬品卸", blurb: "白鷺製薬藥品的區域批發商，流感季一來，清晨就開始分貨。", sector: "藥品批發", hq: "osaka", sites: ["osaka", "kyoto", "nara"], kin: [{ rel: "supplierOf", to: "g:midori_drug" }], roles: [] },
  { id: "co:shiroha_seizai", kind: "company", name: "白羽製剤工場", blurb: "白鷺製薬的受託製造廠，品管抽驗出了名地嚴。", sector: "受託製藥", hq: "shiga", sites: ["shiga"], kin: [{ rel: "subsidiaryOf", to: "g:shirasagi_pharma" }], roles: [] },
  { id: "co:hoshigusa_drug", kind: "company", name: "ほしくさ薬房", blurb: "站前藥妝的連鎖對手，集點日和みどりドラッグ正面對撞。", sector: "藥妝連鎖", hq: "hyogo", sites: ["hyogo", "osaka"], kin: [{ rel: "rivalOf", to: "g:midori_drug" }], roles: [] },
  { id: "co:toumei_medical", kind: "company", name: "透明メディカル機器", blurb: "診所用小型檢查儀器的經銷商，也替研究所代跑器材認證文件。", sector: "醫療器材", hq: "kyoto", sites: ["kyoto", "osaka"], kin: [{ rel: "supplierOf", to: "g:shirasagi_pharma" }], roles: [] },
];
