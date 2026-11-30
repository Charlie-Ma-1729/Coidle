// energy 的深度模組（共用資料層）。設計見 docs/venture-energy.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「energy」那個子對話所有。注意：只放動作清單與型別，**不要** import energyCore／energyPrice（它們依賴 ventureSpecs，
// 而這個檔案在 ventureKit 的靜態 import 鏈上，會造成循環）；server／client 直接用相對路徑 import 核心。
import type { DeepModule } from "./index";

export const ENERGY_DEEP: DeepModule = {
  kind: "energy",
  /** 有深度狀態的實例不能再用 ventureOps 買舊資產（框架：ventureKit.ts） */
  lockLegacyAssets: true,
  actions: {
    siteApply: { label: "申請場址", scope: "ops" },
    unitBuild: { label: "蓋機組／蓄電", scope: "ops" },
    gridApply: { label: "電網併聯", scope: "ops" },
    setRoute: { label: "賣電制度", scope: "fin" },
    setDispatch: { label: "蓄電與生質調度", scope: "ops" },
    unitSell: { label: "賣出機組", scope: "ops" },
    ppaSign: { label: "簽 PPA", scope: "fin" },
    bidSet: { label: "日前競標", scope: "ops" },
    certSell: { label: "賣出証書", scope: "fin" },
    setDest: { label: "跨區送電", scope: "fin" },
    rankUp: { label: "升級資格", scope: "fin" },
    researchStart: { label: "研發", scope: "ops" },
    maintDo: { label: "維護", scope: "ops" },
    localDeal: { label: "地方關係", scope: "ops" },
    hedgeOpen: { label: "開避險", scope: "fin" },
    hedgeClose: { label: "平避險", scope: "fin" },
    capBid: { label: "容量拍賣報價", scope: "fin" },
    eventPick: { label: "處理事件", scope: "ops" },
  },
};
