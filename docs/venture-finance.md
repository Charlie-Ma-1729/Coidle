# 金融業（finance）事業

階段 8 的玩家事業。分期：**8.0 前置（已完成）** → 8.1a 集團點數／信用卡 → 8.1b 保險 → 8.1c 證券手續費 → 8.2 玩家放款。定案內容見 `roadmap-phases.md` 階段 8，資金路徑見 `equity.md` 第十一條。

## 8.0 前置（2026-12-02 完成）

### 開業門檻（`finBizGate`，`shared/src/game/deep/financeRules.ts`）
全部成立才能開辦（`foundVenture` 用 `finBizGateOf(s)`，介面 `GroupHome.tsx` 的「開辦新事業」顯示缺哪一項）：
1. 已設立集團，且集團是**分配制**（有集團庫，準備金才有出資口袋）；
2. 商場 Lv.7 以上（`FIN.minLevel`）；
3. 目前不在重整中；
4. **360 遊戲日（＝12 遊戲月）內沒有逾期、違約、重整**：用 `FinanceState.troubleTick`（逾期漏繳與進入重整時寫入）加貸款歷史「defaulted」；
5. 360 遊戲日內稅務稽查沒有 `fine`／`suspend` 的重大違規。

### 鎖定準備金
- 開辦時從出資口袋（集團庫優先、不足由商場）同時扣「開辦費＋準備金」（`FIN.reserveBase` ＝ `vScale(25M)`＝¥300M）；只有開辦費計入 `today.fixed`，準備金進事業現金並由 `deep.finance.reserve` 鎖住。
- `server/src/sim/wallet.ts` 的 `walletOf`／`balanceOf` 回傳 `cash − lockedOf`，集團撥款、付款都動不到鎖定部分。
- 動作 `topUpReserve`（`ventureAct`）：自由現金 → 鎖定，總額不變，不能超過可動用現金。
- 撤退事業：現金（含準備金）與資產退款一起回集團庫（守恆）。
- 準備金不足時（低於 `FIN.reserveBase`）畫面金庫閃紅燈；之後 8.1a／8.1b 以準備金水位限制新發點數與新承保。

### 營運（先給一個可運轉的骨架，數字是佔位）
- 資產：`branch` 分行（上限 `finBranchMax = clamp(level−5, 0, 6)`）；價格線：`fee` 手續費倍率。
- 每日（`financeDay`）：需求 = `baseDemand`(42) × 事業規模 × 季節（`finSeason`）× 價格係數；每間分行一天最多辦 `branchCap`(5) 件，辦理件數 = min(容量, 需求)；營收 = 件數 × `feePerCase` × 倍率；成本 = 分行數 × `branchUpkeep`。營收乘 `VENTURE_REV.finance`（目前 1.0）。
- 事件：bank_run、audit、fraud（骨架，影響之後在 8.1 接準備金）。
- ⚠ **平衡數字全是佔位**：8.1 加入點數／保險／手續費收入之後，一起用 `server/src/bots/financesweep.ts`（待寫）掃，再定 `VENTURE_REV.finance`。開辦費沿用全站 `openMult` 2.5（路線圖寫的 ×2 以實作為準）。

### 畫面（`client/src/screens/deep/`）
`FinanceScene.tsx`（銀行街景卡、營運報表、鎖定準備金卡、之後各期預告）＋ `FinanceStage.ts`／`FinanceStage.sim.ts`／`FinanceStageView.tsx`（Pixi：總行、金庫金條堆＝準備金水位、最多 6 間分行、窗口亮燈＝辦理中、門口排隊＝需求超過容量、硬幣從分行滾向金庫、右上 14 天走勢）。沿用 `st-facmap` 容器與 `pixiLife`，已用瀏覽器看過：桌面、手機寬度、追加準備金後金條變滿、在集團首頁與事業頁來回切 4 次只留 1 個畫布、無新增 console 錯誤。

### 實作紀錄／交接
- 型別／註冊：`ventures.ts`（`VentureKind += "finance"`）、`ventureSpecs.ts`（`FINANCE_SPEC`）、`deep/index.ts`、伺服器 `sim/deep/finance.ts`、客戶端 `screens/deep/index.ts`。
- 測試：`server/src/financeBiz.test.ts`（門檻、開辦守恆、鎖定、追加、撤退守恆、每日模擬）、`client/src/screens/deep/FinanceStage.sim.test.ts`。
- 還沒做：保費／理賠、點數、放款的守恆測試（各期實作時補，先改 `equity.md` 再寫）；`financesweep.ts`；Overseer 稽核看板。
- 下一步 **8.1a**：集團點數／信用卡，未兌換點數＝負債並由 `reserveOf` 撐腰（讀 `deep.finance.reserve`）。
