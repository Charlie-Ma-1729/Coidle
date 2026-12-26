// 賽馬事業的深度登記：玩家可以做的動作。
import type { DeepModule } from "./index";

export const KEIBA_DEEP: DeepModule = {
  kind: "keiba",
  actions: {
    site: { label: "選定用地與命名", scope: "authority" },
    trainer: { label: "聘用或解聘調教師", scope: "authority" },
    breed: { label: "配種", scope: "fin" },
    foal: { label: "幼駒拍賣或寄養", scope: "fin" },
    auto: { label: "自動配種設定", scope: "fin" },
    shop: { label: "美食層開店、升級、撤店", scope: "fin" },
    price: { label: "美食層定價" },
    promo: { label: "舉辦活動", scope: "fin" },
  },
};
