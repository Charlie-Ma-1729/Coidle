// finance（金融業）的深度模組：動作清單。規則在 deep/financeRules.ts；動作處理在 server/src/sim/deep/finance.ts。
import type { DeepModule } from "./index";

export const FINANCE_DEEP: DeepModule = {
  kind: "finance",
  actions: {
    topUpReserve: { label: "追加準備金（從事業現金鎖進準備金）", scope: "fin" },
    setIns: { label: "保險業務（開放承保／承保上限）" },
    setLend: { label: "放款業務（開放／最低評等／單筆與總額上限）" },
    setCard: { label: "集團卡還元方案（0 不發點數／1 輕量／2 標準／3 高額）" },
    setInterop: { label: "集團點數與私鐵交通卡互通（開關）" },
  },
};
