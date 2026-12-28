import type { Climate, LoanProduct } from "./finance";
import type { GuestPrefs, RestockRule, RndPace, ReviewReplyId, SlotKind, TechPlan } from "./types";

/** 玩家指令：前端送出、伺服器驗證並套用 */
export type Command =
  | { type: "touch" }
  | { type: "setPrice"; shopId: string; price: number }
  | { type: "setAutoPrice"; shopId: string; on: boolean }
  /** 直營店統一定價：全體、某樓層或某產業，設成參考價的幾 % */
  | { type: "setPriceBulk"; scope: "all" | "zone" | "group"; key?: string; pct: number }
  | { type: "setHours"; open: number; close: number; offDay?: boolean }
  /** 概念定位：第一次免費，之後要付費並有冷卻 */
  | { type: "setConcept"; id: string }
  | { type: "setRestock"; shopId: string; rule: Partial<RestockRule> }
  /** 統一補貨頁：把同一組規則套到多間店（例如整層樓） */
  | { type: "setRestockMany"; shopIds: string[]; rule: Partial<RestockRule> }
  /** 統一調整補貨預算：把所有要自己進貨的店的每日預算依新舊倍率比例縮放，並記住倍率給之後的新店用 */
  | { type: "setRestockBudget"; mult: number }
  | { type: "orderStock"; shopId: string; qty: number; /** 急件：貴三成、交期縮短 */ rush?: boolean }
  | { type: "setCleaning"; level: 0 | 1 | 2 }
  | { type: "setMaintenance"; level: 0 | 1 | 2 }
  | { type: "setGuard"; level: 0 | 1 | 2 | 3 }
  | { type: "rowdyPolice" }
  | { type: "rowdyCalm" }
  | { type: "setPr"; level: 0 | 1 | 2 | 3 }
  | { type: "setIntel"; level: 0 | 1 | 2 }
  | { type: "setLegal"; level: 0 | 1 | 2 }
  | { type: "setShady"; what: "evade" | "smuggle" | "acct"; level: 0 | 1 | 2 | 3 }
  | { type: "amendTax" }
  | { type: "setPolitics"; level: number }
  | { type: "setHqLegal"; level: number }
  | { type: "tenderPeek"; kind: string; tenderId: string }
  | { type: "ventureSpecial"; vkey: string; action: string; arg?: number }
  | { type: "joinTie"; kind: "gang" | "official" | "guild" }
  | { type: "quitTie"; kind: "gang" | "official" | "guild"; confess?: boolean }
  | { type: "setCrew"; kind: "cleaning" | "maintenance"; staff: number }
  | {
      type: "buildShop";
      slot: number;
      category: string;
      /** 店名（沒有＝依業態自動命名） */
      name?: string;
      /** 佔幾格（缺＝1；要開了「樓層空地化」旗標，且在業態 footprint 允許的大小內） */
      span?: 1 | 2 | 4;
      /** 要一起吸收的空格（規劃模式；缺＝自動挑同區的空格） */
      cells?: number[];
    }
  /** 自營店改店名（出租中的租戶店名由品牌決定） */
  | { type: "renameShop"; shopId: string; name: string }
  /** 自營店歇業：店面空出來，庫存與工坊進度作廢，不退費 */
  | { type: "closeShop"; shopId: string }
  /** 取消施工中的店面工程（buildId）或大型設施工程（facility）；退費規則見 cancelBuild.ts */
  | { type: "cancelBuild"; buildId?: string; facility?: string }
  | { type: "upgradeShop"; shopId: string }
  /** 搬遷：把店搬到同商場另一個空店面，要花錢也要工期（期間歇業） */
  | { type: "moveShop"; shopId: string; toSlot: number }
  | { type: "convertShop"; shopId: string; category: string }
  | { type: "enlargeShop"; shopId: string }
  | { type: "clearLegacy"; slot: number }
  /** 擴建：在已開放的區域多蓋一個店面（越蓋越貴） */
  | { type: "expandZone"; zone: string }
  | { type: "buildFacility"; kind: string }
  /** 設施的營運設定（價格倍率、政策、加值服務、每廳排片）；只改有給的欄位 */
  | { type: "setFacilityOps"; kind: string; priceMult?: number; policy?: string; extra?: boolean; films?: string[] }
  /** 維護設備（設備狀態回到 100） */
  | { type: "maintainFacility"; kind: string }
  /** 招商：接受 / 婉拒營運商的邀約、提前解約收回自營 */
  | { type: "acceptFacilityOffer"; kind: string; offerId: string }
  | { type: "declineFacilityOffer"; kind: string; offerId: string }
  /** 還價（把租金加 10–30%，只能一次）與租約到期的續約決定 */
  | { type: "counterFacilityOffer"; kind: string; offerId: string; mult: number }
  | { type: "resolveFacilityRenewal"; kind: string; action: "renew" | "raise" | "release" }
  | { type: "endFacilityLease"; kind: string }
  | { type: "refreshShop"; shopId: string }
  /** 新鮮度頁：一次幫多間直營店辦新鮮活動（跳過已很新鮮的；錢不夠時依序辦到沒錢為止） */
  | { type: "refreshMany"; shopIds: string[] }
  | { type: "resolveEvent"; uid: string; optionId: string }
  | { type: "resolveAllDefault" }
  /** 處理收件匣的客訴／評價；optionId 是客訴處理方式或評價回覆方式 */
  | { type: "resolveInbox"; uid: string; optionId: string }
  /** 巡場：聽聽此刻店裡客人的心聲 */
  | { type: "patrolStart" }
  | { type: "patrolInspect"; shopId: string; spot: string }
  | { type: "patrolChat"; shopId: string }
  | { type: "patrolDeepen"; issueId: string }
  | { type: "patrolFix"; issueId: string; option: "now" | "schedule" | "pro" }
  | { type: "patrolEnd" }
  | { type: "walkFloor" }
  | { type: "walkAct"; voiceId: string; optionId: string }
  /** 排程優惠活動；省略 startTick 代表現在開始。預算在排程時付掉，開始前取消會全額退回。 */
  | { type: "schedulePromo"; defId: string; startTick?: number }
  | { type: "cancelPromo"; uid: string }
  /** 稽查預告後備戰（none＝照常、basic＝例行整理、full＝全力備戰） */
  | { type: "prepareInspection"; uid: string; level: "none" | "basic" | "full" }
  /** 供應商：換主力、簽／解長約、離線時的自動備援 */
  | { type: "chooseSupplier"; family: string; supplierId: string }
  | { type: "signContract"; supplierId: string; days: number }
  | { type: "cancelContract"; supplierId: string }
  | { type: "legalAction"; uid: string; optionId: string }
  | { type: "setInsurance"; level: number }
  | { type: "setSupplyPrefs"; autoFallback?: boolean; /** 指定某類貨品的首選備用供應商；supplierId 為 null＝取消指定 */ backup?: { family: string; supplierId: string | null } }
  /** 商戰：刺探情報、簽合作協議、反制活動、商戰姿態 */
  /** 和常客互動：招呼、記住喜好、送小禮、保留／取消專屬座位 */
  | { type: "regularAction"; regularId: string; action: "greet" | "remember" | "gift" }
  | { type: "regularVoice"; uid: string; optionId: string }
  | { type: "setMembership"; rate: number }
  /** 研發工坊：開始研發（每間店同時一件）、取消、處理試吃結果、菜單上下架 */
  | { type: "startRnd"; shopId: string; picks: Partial<Record<SlotKind, string>>; /** 節奏（省略＝標準） */ pace?: RndPace; /** 要達成的題目 id */ briefId?: string; /** 一鍵研發：素材由系統隨機搭配（picks 可留空），品質略低、不接題目 */ auto?: boolean }
  | { type: "refineDish"; shopId: string; dishId: string; topic?: string }
  | { type: "foundGroup"; name: string }
  | { type: "renameGroup"; name: string }
  | { type: "foundVenture"; kind: string; name?: string; from?: "mall" | "treasury" }
  | { type: "renameVenture"; kind: string; name: string }
  | { type: "groupTransfer"; from: string; to: string; amount: number }
  | { type: "upgradeGroupFunds" }
  | { type: "groupBorrow"; kind: string; amount: number }
  | { type: "groupRepay"; id: number; amount: number }
  | { type: "opsChoice"; key: string; id: number; option: string }
  | { type: "opsSet"; key: string; what: "policy" | "manager" | "focus"; target: string; value: string }
  | { type: "agency"; key: string; op: "sign" | "level" | "drop"; brand: string; level?: "low" | "mid" | "high" }
  | { type: "staffingOps"; accept?: number; cert?: string; workers?: number; classes?: number; priceMult?: number; tuitionMult?: number; focus?: "dispatch" | "training" | "none" }
  | { type: "resolveStaffingEvent"; optionId: string }
  | { type: "ventureOps"; kind: string; station?: string; assets?: Record<string, number>; prices?: Record<string, number>; focus?: string | "none" }
  | { type: "resolveVentureEvent"; kind: string; optionId: string }
  /** 深度事業的專屬動作：kind 是實例鍵，action 要先登記在 shared 的 DEEP 模組；內容由各事業的 sim/deep/<kind>.ts 處理 */
  | { type: "ventureAct"; kind: string; action: string; args?: Record<string, unknown> }
  /** 政府標案：事業出面投標（price＝每日金額），保證金從事業現金出；撤標要扣一部分保證金 */
  /** kind 是事業 key；kind＝"joint" 時是集團的共同企業體投標，shares 是 {事業 key: 出資比例 %}（加總 100） */
  | { type: "tenderBid"; kind: string; tenderId: string; price: number; shares?: Record<string, number>; collude?: boolean }
  | { type: "tenderWithdraw"; kind: string; tenderId: string }
  | { type: "reviewChoice"; kind: string; choice: "improve" | "withdraw" }
  | { type: "withdrawVenture"; kind: string }
  | { type: "cancelRnd"; shopId: string }
  | { type: "resolveRndEvent"; shopId: string; optionId: string }
  | { type: "tastingAction"; uid: string; action: "list" | "keep" | "discard"; slotIndex?: number }
  | { type: "listDish"; shopId: string; dishId: string; slotIndex?: number }
  | { type: "unlistDish"; shopId: string; slotIndex: number }
  | { type: "discardDish"; dishId: string }
  | { type: "setGuestPrefs"; complaintStance?: "soft" | "balanced" | "firm"; autoReplyReviews?: boolean; reviewByStars?: Record<string, ReviewReplyId>; complaint?: NonNullable<GuestPrefs["complaint"]>; legal?: NonNullable<GuestPrefs["legal"]> }
  /** 科技樹：研發、取消（退回一半費用） */
  | { type: "startTech"; id: string; /** 立項配置（沒有＝標準） */ plan?: TechPlan }
  | { type: "techExperiment"; id: string; optionId: string; /** 數據判讀的答案（沒有＝沒判讀） */ analysis?: number[] }
  | { type: "cancelTech"; id: string }
  /** 招商：簽約（可指定店面）、還價（租金加幾成）、婉拒、處理續約、提前解約 */
  | { type: "signTenant"; candidateId: string; slot?: number }
  | { type: "counterTenant"; candidateId: string; rentMult: number }
  | { type: "declineTenant"; candidateId: string }
  | { type: "resolveTenantAsk"; id: string; accept: boolean }
  | { type: "resolveRenewal"; uid: string; action: "renew" | "raise" | "release" }
  | { type: "terminateLease"; shopId: string }
  /** 主動招商：付洽談費，邀請某業態的品牌來談（約 1.5 遊戲日後變成候選品牌） */
  | { type: "inviteTenant"; category: string; /** 店面大小（2＝大店；沒有＝1 格） */ span?: 1 | 2 | 4; /** 招商接手這間直營店（業態與大小照原店） */ shopId?: string }
  /** 團隊事件：認領一項任務（需要不同隊員各自認領；身分由伺服器填入） */
  | { type: "contribute"; taskId: string }
  /** 猜猜這座商場像是哪裡（只留含蓄線索，答案以雜湊比對） */
  | { type: "setLease"; shopId: string; enabled: boolean; rent?: number; commission?: number }
  /** 向金融機構借款。terms 由伺服器填入（授信氣候），前端送的會被覆蓋 */
  | { type: "takeLoan"; product: LoanProduct; amount: number; terms?: { climate: Climate } }
  /** 還款：指定哪一筆（loanId）與金額；沒給金額＝還清那一筆 */
  | { type: "repayLoan"; loanId: string; amount?: number }
  /** 營業中斷險：0＝退保 */
  | { type: "setBizInsurance"; level: number }
  /** 破產與重整（見 docs/bankruptcy.md）：申請民事再生、申請破產、提出再生計畫（清償率 %）、一次展期協議 */
  | { type: "fileRehab" }
  | { type: "fileBankruptcy" }
  | { type: "submitPlan"; rate: number }
  | { type: "extendLoans" }
  /** 招募缺工店面的店員 */
  | { type: "rehire"; shopId: string }
  /** 提前手動繳清一張稅金／保險帳單（uid＝Obligation.uid），不用等扣款日 */
  | { type: "payBill"; uid: string };
