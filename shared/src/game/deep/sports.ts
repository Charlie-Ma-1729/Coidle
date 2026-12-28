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
  post: { label: "用入札制度送選手出海", scope: "fin" },
  register: { label: "支配下登錄", scope: "fin" },
  develop: { label: "轉為育成" },
  farm: { label: "調整一、二軍" },
  borrow: { label: "租借選手", scope: "fin" },
  loanOut: { label: "外借年輕選手" },
  promote: { label: "升上青訓選手", scope: "fin" },
  manager: { label: "聘請監督", scope: "fin" },
  stadium: { label: "取得球場", scope: "authority" },
  naming: { label: "賣球場冠名權", scope: "fin" },
  seasonTicket: { label: "決定賣不賣季票" },
  shop: { label: "經營場內攤商", scope: "fin" },
  brand: { label: "讓自有品牌進駐攤位" },
};

export const BASEBALL_DEEP: DeepModule = { kind: "baseball", actions };
export const SOCCER_DEEP: DeepModule = { kind: "soccer", actions };
