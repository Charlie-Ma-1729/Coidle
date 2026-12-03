// logistics 的深度模組（共用資料層）。設計見 docs/venture-logistics.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「logistics」那個子對話所有：內容池、公式、動作清單、型別都寫在這裡（或同資料夾下 logistics 開頭的新檔）。
import type { DeepModule } from "./index";
import { INTERNAL, type LogisticsExt } from "./logisticsTypes";

export * from "./logisticsData";
export * from "./logisticsEvents";
export * from "./logisticsTypes";
export * from "./logisticsQual";
export * from "./logisticsTech";

export const LOGISTICS_DEEP: DeepModule = {
  kind: "logistics",
  // 內部運量保留：有車才有效；幅度小，仍受 mergeFx 上限夾限
  fx: (v) => {
    const st = v.deep?.logistics as LogisticsExt | undefined;
    const lvl = st?.internal ?? 0;
    return st && lvl > 0 && (v.assets.trucks ?? 0) + Object.values(st.fleet).reduce((n, x) => n + x, 0) > 0 ? { purchaseMult: 1 - INTERNAL.purchase * lvl, spoilMult: 1 - INTERNAL.spoil * lvl } : {};
  },
  actions: {
    upgrade: { label: "升級調度系統" },
    route: { label: "路線設定（開關、報價、最低接單價）" },
    fleet: { label: "買賣車輛" },
    warehouse: { label: "買賣倉庫" },
    rent: { label: "倉庫租金" },
    policy: { label: "排班、維修、保險、油料避險" },
    event: { label: "處理調度事件" },
    base: { label: "開設／關閉營業所" },
    hub: { label: "設定營運重心" },
    zone: { label: "地方營運優先度" },
    permit: { label: "申請運輸許可" },
    tech: { label: "研發技術" },
    contract: { label: "簽／續／終止長約" },
    dispatch: { label: "營業所之間轉運車輛" },
  },
};
