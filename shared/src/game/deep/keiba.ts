// 賽馬事業的深度登記：玩家可以做的動作。
import type { DeepModule } from "./index";

export const KEIBA_DEEP: DeepModule = {
  kind: "keiba",
  actions: {
    site: { label: "選定用地與命名", scope: "authority" },
    recruit: { label: "招募練馬師", scope: "fin" },
    hire: { label: "聘用或解聘練馬師", scope: "authority" },
    breed: { label: "配種", scope: "fin" },
    foal: { label: "幼駒拍賣或寄養", scope: "fin" },
    auto: { label: "自動配種設定", scope: "fin" },
    shop: { label: "攤位開店、升級、撤店", scope: "fin" },
    issue: { label: "處理開賽日狀況" },
    price: { label: "攤位定價" },
    restock: { label: "攤位進貨" },
    promo: { label: "舉辦活動", scope: "fin" },
  },
};
