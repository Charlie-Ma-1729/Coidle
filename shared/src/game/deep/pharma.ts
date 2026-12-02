// pharma（藥妝・醫療）的深度模組：動作清單。規則在 deep/pharmaRules.ts；動作處理與每日模擬在 server/src/sim/deep/pharma.ts。
import type { DeepModule } from "./index";

export const PHARMA_DEEP: DeepModule = {
  kind: "pharma",
  actions: {
    build: { label: "開店／開診所／蓋配送倉", scope: "fin" },
    sell: { label: "收掉（退回部分成本）", scope: "fin" },
    applyClinic: { label: "申請診所開設許可", scope: "fin" },
    setCover: { label: "設定備貨天數" },
    hireDoctor: { label: "加聘醫師", scope: "fin" },
    fireDoctor: { label: "減少醫師" },
    setLoyalty: { label: "會員點數方案" },
    startProject: { label: "立項研發", scope: "fin" },
    gate: { label: "研發關卡：繼續／加碼", scope: "fin" },
    abandon: { label: "放棄研發專案" },
    setQc: { label: "品管等級" },
    setSupply: { label: "自家供貨方案（商場健康／美容店進貨折扣）", scope: "fin" },
  },
  lockLegacyAssets: true,
};
