// 管理室看的中文說法：追蹤器的動作代號、稽核代號 → 口語中文。
// 新增指令或玩家 API 時要在這裡補名稱（server/src/actionNames.test.ts 會擋漏掉的）。
import { DEEP } from "./deep";

export const COMMAND_NAMES: Record<string, string> = {
  touch: "打開商場看看", setPrice: "改售價", setAutoPrice: "開關自動定價", setPriceBulk: "批次統一定價", setHours: "改營業時間", setConcept: "改商場定位",
  setRestock: "改自動補貨規則", setRestockMany: "批次改補貨規則", setRestockBudget: "統一調補貨預算", orderStock: "手動進貨", setCleaning: "調清潔等級", setMaintenance: "調設備維護等級", setGuard: "調保全部", rowdyPolice: "鬧事報警", rowdyCalm: "店長出面安撫", setPr: "調公關部", setIntel: "調情報室", setLegal: "調法務部", setShady: "調整帳務與貨源", amendTax: "修正申告", setPolitics: "政界經營", setHqLegal: "調整集團法務本部", tenderPeek: "打探底價", ventureSpecial: "事業招式", joinTie: "建立往來", quitTie: "斷絕往來", setCrew: "調清潔員／技師人數",
  buildShop: "開新店", renameShop: "改店名", closeShop: "收掉店面", cancelBuild: "取消施工", upgradeShop: "店面翻新升級", moveShop: "店面搬位置", convertShop: "改建成別的業態",
  enlargeShop: "原地擴成大店", clearLegacy: "清掉舊裝潢", expandZone: "擴建店面", buildFacility: "蓋大型設施", setFacilityOps: "調整設施營運", maintainFacility: "維護設施",
  acceptFacilityOffer: "接受設施營運商", declineFacilityOffer: "婉拒設施營運商", counterFacilityOffer: "向設施營運商還價", resolveFacilityRenewal: "處理設施續約", endFacilityLease: "收回設施自營",
  refreshShop: "辦新鮮活動", refreshMany: "批次辦新鮮活動", resolveEvent: "處理事件", resolveAllDefault: "事件全部照預設處理", resolveInbox: "回覆客訴／評價",
  patrolStart: "開始巡店", patrolInspect: "巡店檢查", patrolChat: "巡店聊天", patrolDeepen: "追查巡店問題", patrolFix: "處理巡店問題", patrolEnd: "結束巡店",
  walkFloor: "逛賣場聽心聲", walkAct: "回應客人心聲", schedulePromo: "排優惠活動", cancelPromo: "取消優惠活動", prepareInspection: "準備稽查",
  chooseSupplier: "換主力供應商", signContract: "簽進貨長約", cancelContract: "解除進貨長約", legalAction: "處理法律糾紛", setInsurance: "調整保險", setSupplyPrefs: "改備援供應商設定",
  regularAction: "和常客互動", regularVoice: "回應常客的話", setMembership: "改會員回饋率", startRnd: "開始研發菜色", refineDish: "改良菜色", cancelRnd: "取消研發", resolveRndEvent: "處理研發事件",
  tastingAction: "決定試吃結果", listDish: "菜色上架", unlistDish: "菜色下架", discardDish: "丟掉菜色",
  foundGroup: "成立集團", renameGroup: "集團改名", foundVenture: "開辦事業", renameVenture: "事業改名", groupTransfer: "集團內撥款", groupBorrow: "集團借款", groupRepay: "集團還款", opsChoice: "裁決事業狀況", agency: "品牌代理", opsSet: "調整經營方針", upgradeGroupFunds: "改用集團分帳",
  staffingOps: "調整人力派遣", resolveStaffingEvent: "處理派遣事件", ventureOps: "調整事業經營", resolveVentureEvent: "處理事業事件", ventureAct: "事業操作",
  tenderBid: "投標政府標案", tenderWithdraw: "撤回投標", reviewChoice: "回應事業考核", withdrawVenture: "撤出事業",
  setGuestPrefs: "改客訴處理偏好", startTech: "開始研發科技", techExperiment: "科技實驗抉擇", cancelTech: "取消科技研發",
  signTenant: "簽租戶", counterTenant: "向租戶還價", declineTenant: "婉拒租戶", resolveTenantAsk: "回應租戶要求", resolveRenewal: "處理租約續約", terminateLease: "提前解約", inviteTenant: "主動招商",
  contribute: "認領團隊任務", setLease: "改出租設定", takeLoan: "借款", fileRehab: "申請民事再生", fileBankruptcy: "申請破產", submitPlan: "提出再生計畫", extendLoans: "展期協議", repayLoan: "還款", setBizInsurance: "改營業中斷險", payBill: "提前繳帳單",
};

/** 指令裡的 action 欄位（事業深度動作另從各模組的 label 取） */
const SUB_NAMES: Record<string, Record<string, string>> = {
  regularAction: { greet: "打招呼", remember: "記住喜好", gift: "送小禮" },
  tastingAction: { list: "上架", keep: "留著", discard: "丟掉" },
  resolveRenewal: { renew: "續約", raise: "漲租續約", release: "不續約" },
  resolveFacilityRenewal: { renew: "續約", raise: "漲租續約", release: "不續約" },
};

/** 玩家 API（代號＝路由去掉 /api/） */
export const ROUTE_NAMES: Record<string, string> = {
  "groups/apps": "發起成立集團", "groups/apps/:gid/contributions": "設定集團出資", "groups/apps/:gid/mallpay": "設定商場出資", "groups/apps/:gid/consent": "同意商場出資", "groups/apps/:gid/confirm": "確認成立集團", "groups/apps/:gid/decline": "拒絕成立集團",
  "groups/:gid/open": "集團開新商場", "groups/:gid/card": "設定集團共用會員回饋率", "groups/:gid/funds": "集團資金上繳／撥入", "groups/:gid/hq": "設定集團總部", "groups/:gid/sale": "出讓集團股份", "groups/:gid/capital": "申請集團注資", "groups/:gid/contribute": "申請以商場股份入股", "groups/:gid/buyback": "集團買回股份", "groups/:gid/dividend": "集團發股利", "groups/:gid/takeover": "承接長期未上線的集團股份", "malls/:id/takeover": "承接長期未上線的商場股份", "groups/:gid/perm": "改集團授權",
  "group-requests/:gid/accept": "買下集團股份", "group-requests/:gid/approve": "核准集團申請", "group-requests/:gid/reject": "駁回集團申請",
  "me/profile": "改個人資料", malls: "開新商場", "malls/join": "加入商場", "malls/:id/commands": "經營指令", "malls/:id/commands/preview": "試算指令花費", "malls/:id/role": "換職位", "malls/:id/gov/bid": "競拍特許出價", "malls/:id/gov/withdraw": "撤回特許出價", "malls/:id/gov/shop": "指定特許商品販售店", "malls/:id/gov/bond": "購買公債", "keiba/race/:race/quote": "查詢馬券賠率", "keiba/race/:race/bet": "購買馬券", "keiba/win5": "購買 WIN5", "malls/:id/gov/take": "承接政府委託", "malls/:id/leave": "退出商場", "malls/:id/members/:uid/kick": "請成員離開", "malls/:id/perms/:uid": "改成員授權", "malls/:id/approvals/:aid": "審核成員申請", "malls/:id/transfer": "轉讓創辦人",
  "malls/:id/shares/transfer": "轉讓持股", "malls/:id/shares/offer": "出價賣股給股東", "shares/offers/:oid/respond": "回應股份出價", "malls/:id/shares/buyback": "商場買回股份", "malls/:id/dividend": "發股利", "me/escrow/claim": "領取託管的股利", "malls/:id/capital": "申請注資", "capital/:rid/respond": "回應注資申請",
  "market/:key/order": "股市下單", "market/orders/:id/cancel": "取消股市預約單", "malls/:id/site": "選站／搬遷", "malls/:id/stations": "自建軌道／沿線開發", "malls/:id/exit": "休館／出讓／撤店", "listings/:id/offer": "出價受讓商場", "malls/:id/rename": "商場改名", "malls/:id/invite/regenerate": "換邀請碼", "malls/:id/clock": "調整商場時間（暫停／流速）", "put malls/:id/notify/prefs": "改通知設定",
  "malls/:id/world/alliance": "邀請聯名", "malls/:id/world/alliance/:aid/respond": "回應聯名邀請", "malls/:id/world/alliance/:aid/end": "結束聯名", "malls/:id/world/alliance/:aid/joint": "辦聯名活動", "malls/:id/world/compete": "搶客", "malls/:id/world/rowdy": "派人鬧場", "malls/:id/world/smear": "做文章", "malls/:id/world/troll": "雇水軍", "malls/:id/world/disclose": "追查匿名貼文", "malls/:id/world/mole": "收買內線", "malls/:id/social/posts": "發町聲貼文", "malls/:id/social/posts/:pid/react": "按讚／轉發", "malls/:id/social/follow": "追蹤帳號", "malls/:id/social/me": "設定町聲個人帳號", "malls/:id/social/bio": "改町聲自介", "malls/:id/social/art": "換町聲頭像／橫幅", "malls/:id/world/probe": "查帳", "malls/:id/world/tip": "檢舉逃稅", "malls/:id/world/sic": "請官員關照", "malls/:id/world/expose": "爆集團黑料", "malls/:id/world/special": "事業出手", "malls/:id/world/scout": "刺探對手", "malls/:id/world/trade/funds": "跨商場匯款", "malls/:id/world/trade/goods": "跨商場送貨", "malls/:id/world/rail-lines": "申請私鐵路線", "malls/:id/world/guild": "加入／退出公會",
  "malls/:id/world/insurance": "向玩家保險公司投保", "malls/:id/world/loans": "向玩家借款", "malls/:id/world/loans/repay": "償還玩家借款",
  "malls/:id/world/jv": "邀請合資", "malls/:id/world/jv/:jid/respond": "回應合資邀請", "malls/:id/world/jv/:jid/cancel": "取消合資邀請", "malls/:id/world/jv/:jid/end": "提出解散合資", "malls/:id/world/jv/:jid/agree": "同意解散合資",
  "malls/:id/world/sales": "出售事業", "malls/:id/world/sales/:sid/respond": "回應事業收購", "malls/:id/world/sales/:sid/cancel": "取消事業出售",
  "malls/:id/brand-entries": "申請品牌進駐", "malls/:id/brand-names": "設定品牌名稱", "malls/:id/own-brands": "招自己的品牌進駐", "malls/:id/brand-entries/:eid/counter": "進駐條件還價", "malls/:id/brand-entries/:eid/accept": "接受品牌進駐", "malls/:id/brand-entries/:eid/leave": "品牌撤出", "malls/:id/brand-entries/:eid/withdraw": "撤回進駐申請",
  "malls/:id/media": "提出作品首發", "malls/:id/media/:mid/accept": "接受作品首發", "malls/:id/media/:mid/decline": "婉拒作品首發", "malls/:id/media/:mid/list": "作品上架", "malls/:id/media/:mid/delist": "作品下架",
  "malls/:id/world/deals/commission": "發包事業委託", "malls/:id/world/deals/joint": "邀請聯合投標", "malls/:id/world/deals/:did/respond": "回應集團合作", "malls/:id/world/deals/:did/cancel": "取消集團合作",
  "ipo/:oid/order": "認購 IPO", "ipo/:oid/withdraw": "撤回 IPO 認購", "malls/:id/world/ipo": "發起 IPO", "malls/:id/world/ipo/:oid/cancel": "取消 IPO",
  "reit/:mid/buy": "認購 REIT", "reit/:mid/force": "強制處理 REIT", "reit/:mid/ask": "掛賣 REIT", "reit/ask/:aid/cancel": "取消 REIT 掛賣", "reit/ask/:aid/buy": "買 REIT 掛賣單", "malls/:id/world/reit/offer": "發行 REIT（售後租回）", "malls/:id/world/reit/cancel": "取消 REIT 發行", "malls/:id/world/reit/redeem": "贖回 REIT", "malls/:id/bankruptcy/pledge": "重開商場出資", "malls/:id/bankruptcy/unpledge": "取消重開出資", "malls/:id/bankruptcy/reopen": "重開商場",
  "malls/:id/resolutions": "提出股東會議案", "resolutions/:rid/vote": "股東會投票", "resolutions/:rid/withdraw": "撤回議案",
  "book/:mid/order": "股權限價單下單", "book/orders/:oid/cancel": "取消股權掛單",
  tob: "發起公開收購", "tob/:tid/tender": "應賣公開收購", "tob/:tid/accept": "接受公開收購條件", "tob/:tid/extend": "延長公開收購", "tob/:tid/raise": "公開收購加價", "tob/:tid/pill": "發動毒藥丸", "tob/:tid/withdraw": "撤回公開收購",
};

export const UNKNOWN_ACTION = "其他操作";

/** 追蹤器的動作代號 → 中文（認不得的一律「其他操作」，不露代號） */
export function actionLabel(name: string): string {
  if (!name.startsWith("cmd.")) return ROUTE_NAMES[name] ?? UNKNOWN_ACTION;
  const [, type = "", sub] = name.split(".");
  const base = COMMAND_NAMES[type];
  if (!base) return UNKNOWN_ACTION;
  if (!sub) return base;
  if (type === "ventureAct" || type.startsWith("venture")) {
    for (const m of Object.values(DEEP)) if (m.actions[sub]) return `${base}：${m.actions[sub]!.label}`;
    return base;
  }
  const s = SUB_NAMES[type]?.[sub];
  return s ? `${base}：${s}` : base;
}

export const AUDIT_NAMES: Record<string, string> = {
  "overseer.login": "管理員登入", "overseer.login.fail": "管理員登入失敗", "overseer.login.blocked": "管理員登入被鎖", "overseer.create": "建立管理員", "overseer.rotate": "換管理金鑰", "overseer.rotate-key": "換管理金鑰", "admin.denied": "非管理員闖後台被擋", "spectate.open": "旁觀商場",
  "mall.rename": "商場改名", "mall.funds": "改商場資金", "mall.level": "改商場等級", "mall.clock": "改商場時鐘", "mall.notice": "發商場通知", "mall.member-add": "加成員", "mall.member-remove": "移出成員", "mall.owner": "轉讓創辦人", "mall.dissolve": "解散商場", "mall.flag": "改功能旗標", "mall.settle-grants": "補發起始資金", "mall.ventureLab": "布置事業實驗室", "mall.sandbox": "轉為測試商場",
  "user.rename": "改玩家暱稱", "user.logout-all": "登出玩家所有裝置", "user.reset-password": "重設玩家密碼", "user.delete": "刪除玩家",
  "npc.settings": "改 NPC 自動出手設定", "npc.override": "調整 NPC", "npc.clear": "清除 NPC 調整", "npc.act": "手動讓 NPC 出手",
  "event.create": "新增事件", "event.retire": "事件下架", "event.activate": "事件上架", "event.trigger": "觸發事件", "weather.set": "改天氣", "supply.shock": "觸發供應衝擊",
  "market.halt": "股市暫停交易", "market.resume": "股市恢復交易", "market.limits": "改股市上限",
  "metrics.export": "匯出伺服器數據", "balance.export": "匯出平衡數據", "track.export": "匯出追蹤資料", "insurance.view": "查看玩家保險", "lending.view": "查看玩家放款", "venture.view": "查看集團事業",
};

export function auditLabel(action: string): string {
  const failed = action.endsWith(".failed");
  const base = failed ? action.slice(0, -".failed".length) : action;
  const name = AUDIT_NAMES[base] ?? (base.startsWith("ai.") ? "AI 內容操作" : base.startsWith("http.") ? "其他管理操作" : UNKNOWN_ACTION);
  return failed ? `${name}（失敗）` : name;
}
