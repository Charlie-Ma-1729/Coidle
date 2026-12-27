// estate（不動產開發）的深度模組：動作清單。規則在 shared/src/game/estate.ts；買地、施工與動作處理在 server/src/sim/deep/estate.ts。
import type { DeepModule } from "./index";

export const ESTATE_DEEP: DeepModule = {
  kind: "estate",
  actions: {
    buyLot: { label: "買地（駅前／住宅街／郊外）", scope: "fin" },
    build: { label: "發包蓋住宅或商辦大樓", scope: "fin" },
    cancelBuild: { label: "中止施工（退 50% 工程款）", scope: "fin" },
    demolish: { label: "拆除建物（退 20% 造價）", scope: "fin" },
    sellLot: { label: "賣地（依地價指數）", scope: "fin" },
    buyMallLand: { label: "買下商場所在地（免付地租）", scope: "fin" },
    sellMallLand: { label: "賣回商場所在地", scope: "fin" },
    presale: { label: "住宅大樓預售", scope: "fin" },
    rentOut: { label: "未售戶轉出租", scope: "fin" },
    startRenewal: { label: "啟動都更案", scope: "fin" },
    visitOwners: { label: "都更：拜訪地主", scope: "fin" },
    applyRenewal: { label: "都更：申請認可開工", scope: "fin" },
    dropRenewal: { label: "放棄都更案", scope: "fin" },
    setTieUp: { label: "商場連動契約（住民優待）", scope: "fin" },
  },
  lockLegacyAssets: true,
};
