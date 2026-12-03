# 集團控股公司：執行計畫

規格在 [group-holding.md](group-holding.md)。2026-12-03 使用者授權：每期做完就 commit，接著自動往下一期（不 push、不部署）；每步做完在 Windows 鏡像跑 typecheck 與相關測試（`scripts/mirror.ps1`）。

## 上線方式
- 第 1 期獨立上線。
- 第 2–5 期放在總開關 `GROUP_HOLDING.enabled`（預設 false）後面，第 5 期驗收完才打開。原因：只做完第 2 期時，事業還掛在商場上、上市也還認舊集團，玩家用了會卡住。
- 開關關閉時，介面不出現、指令拒絕。

## 第 1 期：開辦費遞增（規格第 5 節）
狀態：2026-12-03 已實作（集團開商場的部分在第 2 期一起做）。
1. `shared/src/game/equity.ts`：新增 `foundingFee(第幾座)`（2–4 座 ¥400 萬，之後每座 +¥200 萬）。
2. `server/src/db/db.ts`：`MIGRATIONS` 尾端加 `users.malls_founded`；初值＝目前擁有（`is_owner=1`、非測試）的商場數。現有的 `founded_count` 加入別人商場也會 +1，不能拿來算座數。
3. `server/src/db/repo.ts`、`services/mallService.ts`：`chargeFounding` 改用遞增費用；開商場後 `malls_founded` +1；`wealth().foundCost` 回傳下一座的費用。
4. `client`（`Lobby.tsx`、`Overview.tsx`）：顯示這次是第幾座、費用多少、其中多少是不退的規費。
5. 測試：費用表；第 5 座扣 ¥600 萬但商場只拿 ¥400 萬；加入別人商場不算座數；錢不夠時不扣款也不開商場。

認定：上線前已開的商場不補收，但算在座數裡（已有 6 座的人，下一座是第 7 座，¥1,000 萬）。

## 第 2 期：集團實體與股權（第 1–4 節）
狀態：2026-12-03 已實作（總開關關閉）。程式：`shared/src/game/holding.ts`、`server/src/world/holding.ts`、`server/src/db/holdingRepo.ts`、`client/src/components/finance/GroupHolding.tsx`（個人財務的「集團」分頁）、測試 `server/src/holding.test.ts`。
實作時定的細節：沒有個人股份、也沒被設定授權的集團股東只能檢視；掌權者自動成為旗下商場成員，其他股東只加入集團過半的商場；成立申請與加入申請 12 小時過期；回購如果會讓「已掌權別的集團」的人超過 50% 就擋下；放入持股換股按不低於淨資產的估值。
1. 資料表：集團、持股、成立申請與確認（含預扣）、成員授權。
2. `shared`：掌權者認定、50% 上限、估值分股、設立費分攤（含零頭）——純函式。
3. `server`：新的集團服務（成立流程、逾時退款、加入、回購、股利）。
4. 商場權限：集團視為股東；`authorityOf`、`permGate` 認得集團身分。
5. 畫面：成立流程、股東與授權。
6. 測試：成立前後錢與股份守恆、逾時全退、50% 上限、權限。

## 第 3 期：事業與集團庫搬到集團（第 8 節資金部分）
狀態：2026-12-03 盤點完，**等使用者決定下面三件事才開工**。

盤點：事業模擬碼讀寫商場的欄位有 `today`、`ventures`、`site`、`level`、`seed`、`shops`、`group`、`tick`、`totalRevenue`、`funds`、`workshop`、`members`。事業以外還讀 `ventures` 的有：`sim/{commands,commission,groupReview,state,step,synergy,tender,tenderJoint,wallet,workshop}.ts`、`world/{groupDeals,insurance,jv,railLines,ventureSale}.ts`、`mallService.ts`、`shared` 的估值與帳本。

待決定（建議值）：
1. 事業給商場的好處（導流、供貨折扣、客流分析、研發費折扣等）給哪些商場：建議只給集團持股過半的商場；有地區性的事業只給同一都道府縣的商場，沒有地區性的給全部過半商場。
2. 事業需要讀商場資料（等級、店面、工坊、營收）時看哪座：建議看集團持股過半的商場合計（等級取最高、店面與營收加總）。
3. 集團還沒有任何過半商場時：建議事業照常營運，但不能開新事業。

1. 集團狀態與集團時鐘（伺服器時間推進、離線照常）。
2. `sim/ventures.ts`、`sim/ventureKit.ts` 改成吃集團狀態；12 個事業逐一接上。
3. 事業與商場之間的連動改走 `at_tick` 信件。
4. 撥款、股利、注資路徑。
5. 測試：決定性、守恆、12 個事業各跑一次模擬。

這期工作量最大。開工前先列出事業讀寫商場狀態的所有地方，再決定拆幾步。

## 第 4 期：總部與地區（第 6、7 節）
1. 模擬算總部地租，給使用者確認。
2. 總部選擇、月結地租、最後一座商場離開時重選。
3. 事業的加成與災害改看自己的區域或總部。

## 第 5 期：稅、上市併購、首頁（第 8、9 節）
1. 合併申報。
2. 上市、次級市場、公開收購改以集團股份為單位；保留已上市商場。
3. 集團首頁與 Pixi 場景，附瀏覽器實際截圖。
4. 管理室確認沒有舊集團、有沒有已上市商場；平衡模擬寫進 `balance-report.md`；打開總開關。
