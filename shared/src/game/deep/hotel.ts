// hotel 的深度模組（共用資料層）。設計見 docs/venture-hotel.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「hotel」那個子對話所有：動作清單在這裡；內容池與公式在同資料夾 hotelData.ts／hotelRules.ts。
// 注意：hotelData／hotelRules 不從 deep/index.ts 匯出（框架檔不碰），server 與 client 用相對路徑 import。
import type { DeepModule } from "./index";

export const HOTEL_DEEP: DeepModule = {
  kind: "hotel",
  actions: {
    setRates: { label: "調整房價（模式與各房型倍率）" },
    setMealPlans: { label: "設定各房型的餐方案" },
    setChannels: { label: "調整通路占比" },
    setPolicy: { label: "取消政策與超賣比例" },
    setShifts: { label: "排班強度" },
    maintain: { label: "維護計畫（預防／事後）" },
    setManager: { label: "委任支配人（自動營運）" },
    build: { label: "新增客房" },
    demolish: { label: "拆除客房", scope: "authority" },
    chooseSite: { label: "選定溫泉地（開張前）", scope: "authority" },
  },
};
