// food（外食・食品）的深度模組：動作清單。規則在 deep/foodRules.ts；動作處理與每日模擬在 server/src/sim/deep/food.ts。
import type { DeepModule } from "./index";

export const FOOD_DEEP: DeepModule = {
  kind: "food",
  actions: {
    build: { label: "蓋食品工廠／通路櫃位", scope: "fin" },
    sell: { label: "收掉（退回部分成本）", scope: "fin" },
    openOutlet: { label: "在車站前開外食分店", scope: "fin" },
    closeOutlet: { label: "關閉外食分店", scope: "fin" },
    signContract: { label: "簽外部通路合約", scope: "fin" },
    cancelContract: { label: "提前解約（賠違約金）", scope: "fin" },
    developBrand: { label: "研發新的自有品牌", scope: "fin" },
    improveBrand: { label: "改良自有品牌", scope: "fin" },
    setBrandCat: { label: "指定舊品牌的業態" },
    retireBrand: { label: "停掉一個自有品牌" },
    setRun: { label: "生產強度" },
    setQa: { label: "品管等級" },
    setMkt: { label: "行銷等級" },
  },
  lockLegacyAssets: true,
};
