// tech（科技・電商支付）的深度模組：動作清單。規則在 deep/techRules.ts；動作處理與每日模擬在 server/src/sim/deep/tech.ts。
import type { DeepModule } from "./index";

export const TECH_DEEP: DeepModule = {
  kind: "tech",
  actions: {
    build: { label: "蓋物流中心／取貨櫃站／支付營運中心／基地台／館內網路／採購中心", scope: "fin" },
    sell: { label: "收掉（退回部分成本）", scope: "fin" },
    setPoints: { label: "點數還元方案" },
    setShip: { label: "配送費方案" },
    setPromo: { label: "促銷方案" },
    setSec: { label: "資安等級" },
    setPush: { label: "加盟店開拓團隊" },
    setAna: { label: "大數據客流分析等級" },
    setInterop: { label: "支付與私鐵交通卡互通（開關）" },
  },
  lockLegacyAssets: true,
};
