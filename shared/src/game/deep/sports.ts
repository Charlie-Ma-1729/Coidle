// 職業運動的深度登記：玩家可以做的動作（實際處理在伺服器的聯賽服務，過了權限檢查才執行）。
import type { DeepModule } from "./index";

const actions: DeepModule["actions"] = {
  join: { label: "收購或創立球隊", scope: "authority" },
  style: { label: "決定比賽方針" },
  price: { label: "決定票價", scope: "fin" },
  upgrade: { label: "升級球場與設施", scope: "fin" },
  sign: { label: "簽下自由球員", scope: "fin" },
  release: { label: "解約", scope: "fin" },
  renew: { label: "續約", scope: "fin" },
  wish: { label: "選秀志願" },
  offer: { label: "向別隊出價", scope: "fin" },
  answer: { label: "回覆別隊出價", scope: "fin" },
  friendly: { label: "下戰書" },
  friendlyAnswer: { label: "回覆戰書" },
};

export const BASEBALL_DEEP: DeepModule = { kind: "baseball", actions };
export const SOCCER_DEEP: DeepModule = { kind: "soccer", actions };
