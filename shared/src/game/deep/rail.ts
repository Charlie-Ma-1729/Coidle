// rail（私鐵與沿線）的深度模組：動作清單。規則在 shared/src/game/rail.ts；施工佇列與動作處理在 server/src/sim/deep/rail.ts。
import type { DeepModule } from "./index";

export const RAIL_DEEP: DeepModule = {
  kind: "rail",
  actions: {
    build: { label: "發包施工（區間、車站、編成）", scope: "fin" },
    cancelBuild: { label: "中止施工（退 50% 工程款）", scope: "fin" },
    through: { label: "簽直通運轉協定", scope: "fin" },
    refitTrain: { label: "中古車整修翻新", scope: "fin" },
    setService: { label: "調整班次密度" },
    setContract: { label: "站前導流契約（協力費換商場客流）", scope: "fin" },
    buyCounter: { label: "增設交通卡發卡櫃台", scope: "fin" },
    setCard: { label: "交通卡折扣檔位" },
    nameCard: { label: "替交通卡命名" },
    setCardInterop: { label: "交通卡點數互通（開關）" },
  },
  lockLegacyAssets: true,
};
