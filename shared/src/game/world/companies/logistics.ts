// logistics 新增的虛構企業（co:）。規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一。
// 這個檔案歸「logistics」那個子對話所有；entities.ts 會自動併入，並由 entities.test.ts 的 validateRegistry 檢查。
import type { WorldEntity } from "../entities";

export const LOGISTICS_COMPANIES: WorldEntity[] = [
  { id: "co:shonan_ec", kind: "company", name: "湘南通販センター", blurb: "篝火ペイメント旗下的電商通路，年底與促銷檔期的宅配量會暴增。", sector: "電商宅配", hq: "kanagawa", sites: ["kanagawa", "osaka"], kin: [{ rel: "subsidiaryOf", to: "g:kagaribi_pay" }], roles: ["shipper"] },
  { id: "co:tomoe_moving", kind: "company", name: "引越しのトモエ", blurb: "三、四月的搬家季是它的旺季，現收現付，不拖帳款。", sector: "搬家", hq: "osaka", sites: ["osaka", "hyogo", "nara"], kin: [{ rel: "customerOf", to: "g:aoba_estate" }], roles: ["shipper"] },
  { id: "co:tsurukame_unyu", kind: "company", name: "鶴亀運輸", blurb: "三津橋商事旗下的老牌運輸行，價格偏低、車況普通，什麼單都接一點。", sector: "貨運", hq: "osaka", sites: ["osaka", "kyoto"], kin: [{ rel: "subsidiaryOf", to: "g:mitsuhashi_trading" }, { rel: "rivalOf", to: "g:hayate_logi" }], roles: [] },
  { id: "co:yamabuki_logi", kind: "company", name: "山吹ロジ", blurb: "朝霧フーズ旗下的冷鏈物流子公司，冷凍冷藏單價偏低，是朝霧的主力承運人。", sector: "冷鏈物流", hq: "osaka", sites: ["osaka", "hyogo"], kin: [{ rel: "subsidiaryOf", to: "g:asagiri_foods" }], roles: [] },
  { id: "co:magokoro_bin", kind: "company", name: "まごころ便", blurb: "日向リテール旗下的社區輕貨配送，價格浮動大，專做門市補貨與社區小件。", sector: "社區宅配", hq: "osaka", sites: ["osaka", "wakayama"], kin: [{ rel: "subsidiaryOf", to: "g:hinata_retail" }], roles: [] },
];
