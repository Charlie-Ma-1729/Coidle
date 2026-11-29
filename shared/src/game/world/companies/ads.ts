// ads 新增的虛構企業（co:）。規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一。
// 這個檔案歸「ads」那個子對話所有；entities.ts 會自動併入，並由 entities.test.ts 的 validateRegistry 檢查。
import type { WorldEntity } from "../entities";

export const ADS_COMPANIES: WorldEntity[] = [
  {
    id: "co:kohaku_beer",
    kind: "company",
    name: "琥珀麥酒",
    blurb: "清流ビバレッジ旗下的啤酒品牌，年末與夏季的電視與看板大戶；法規上不得朝未成年人投放。",
    sector: "酒類",
    hq: "osaka",
    kin: [{ rel: "subsidiaryOf", to: "g:seiryu_beverage" }],
    roles: ["advertiser"],
  },
  {
    id: "co:komachi_izakaya",
    kind: "company",
    name: "小町酒場連鎖",
    blurb: "食卓亭グループ旗下的平價居酒屋連鎖，主打下班後的小聚，晚間檔最有效。",
    sector: "在地餐飲",
    hq: "osaka",
    kin: [{ rel: "subsidiaryOf", to: "g:shokutakutei" }],
    roles: ["advertiser"],
  },
  {
    id: "co:ginrei_pets",
    kind: "company",
    name: "銀鈴寵物生活館",
    blurb: "みどりドラッグ通路上的寵物用品店，客群是週末帶全家出門的飼主。",
    sector: "寵物",
    hq: "kyoto",
    kin: [{ rel: "customerOf", to: "g:midori_drug" }],
    roles: ["advertiser"],
  },
  {
    id: "co:manyo_tea",
    kind: "company",
    name: "萬葉茶舖",
    blurb: "老街上三代經營的茶舖，也是清流ビバレッジ的原料客戶；預算小，但老街拱廊的常客，口碑很好。",
    sector: "在地小店",
    hq: "nara",
    kin: [{ rel: "customerOf", to: "g:seiryu_beverage" }],
    roles: ["advertiser"],
  },
];
