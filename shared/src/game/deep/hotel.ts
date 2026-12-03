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
    leaseSpring: { label: "租賃源泉", scope: "fin" },
    survey: { label: "探勘候補點" },
    applyPermit: { label: "申請溫泉掘削許可（府縣審議）", scope: "fin" },
    drillAt: { label: "掘削（自家或外售）", scope: "fin" },
    setSpring: { label: "源泉利用方式（かけ流し／加水加溫／循環）" },
    setLabel: { label: "溫泉標示（是否掛かけ流し）" },
    buildBath: { label: "新增浴場設施" },
    setBathOps: { label: "日歸り入浴與貸切風呂" },
    setKitchen: { label: "料理風格、食材來源與菜單主題" },
    hire: { label: "調整各職位人數" },
    train: { label: "派員工研修" },
    renewLicense: { label: "更新成分分析書／消防點檢" },
    resolveEvent: { label: "處理飯店事件" },
    stageUp: { label: "申請旅館格升級（審查 7 天）", scope: "authority" },
    startCampaign: { label: "開始季節企劃" },
    research: { label: "建置旅館科技", scope: "fin" },
    replyReview: { label: "回覆評價" },
    redeem: { label: "兌換おもてなしポイント" },
    setPackage: { label: "旅客套票（與同縣私鐵合作）", scope: "fin" },
    chooseSite: { label: "選定溫泉地（開張前）", scope: "authority" },
  },
};
