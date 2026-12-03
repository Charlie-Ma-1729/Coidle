# Coidle 剩餘工作計畫（2026-12-03）

## Context
現有功能已全部部署。這份計畫排剩下的工作，讓之後每個 session 只讀自己那一包就能動工。順序：**A 修錯 → B 文件對齊 → C 金融業收尾 → D 股市 9.1–9.4 → E 舊遺留 → F 小缺陷與驗收 → G 事業深度補完**。

### 使用者已定案（不要再問）
- 集團本部要用的商場資料（來客、天氣、不良紀錄）＝**持股過半商場合計**；任一座過半商場有不良紀錄就不能開金融業。
- 股市階段 9 只做 **9.1–9.4**。
- 修完錯誤與文件後，先做**金融業收尾**。
- 舊遺留四類（收購防衛與反壟斷、樓層收尾、股權揭露與 TOB 補完、授權與租賃小項）都做。
- F、G 清單**全部都做**；「不做」一節的項目**一律不做**。

### 執行方式（使用者 2026-12-03 指定）
- **照順序連續做完 A → G，不要每段停下來等確認**；**分段 commit**（每個子項一個 commit）。不 push、不部署。
- 原本寫「先給使用者看設計」的地方（E3 收購方擴充、G9）改成：先把設計寫進文件並 commit，用本計畫的預設直接往下做，在回報裡列出自行認定的事項。
- 只有兩種情況停下來問：會讓玩家資料遺失或無法回滾的決定，或和已定案原則衝突。
- context 快滿或換 session 時，先更新 `docs/next-plan.md` 的勾選與交接（做到哪、下一步、未解問題），新 session 讀它接著做。

### 通用規則（每包都適用）
- 開工只讀：CLAUDE.md＋`docs/next-plan.md` 自己那節＋列出的檔案。大檔（`mallService.ts`、`routes.ts`、`repo.ts`、各 `venture-*.md`）一律 Grep 再 offset 讀。
- 測試只走鏡像：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/mirror.ps1 -Tests "x.test.ts"`。
- 每個子項一個 commit（只 add 自己的檔案），做完在 `docs/next-plan.md` 勾掉。不部署。
- 新欄位可選、DB 只加在 `MIGRATIONS` 尾端、金流先寫守恆測試、有畫面就附瀏覽器截圖。
- F、G 的清單依文件記載整理，**多數沒有逐項核對程式**：動工第一件事是 Grep 確認還沒做。行號是約略值。

**執行第一步：把本計畫存成 `docs/next-plan.md`**（之後的 session 讀這份）。

---

## A. 集團本部的錯誤 ✅ 2026-12-03 已修（畫面截圖併入 C2；見 group-holding-plan.md 末節）
根因：事業搬到本部後，本部沒有客人、天氣、紀錄；`server/src/sim/step.ts:131` 直接走 `hqRollover`（約 657 行）就 return。

| # | 問題 | 位置 |
|---|---|---|
| A1 | `today.groups`、`groupsByPersona` 永遠是 0 → 信用卡新卡、科技大數據、廣告名單、通用事業的 `GCtx.groups` 失真 | `sim/ventureKit.ts:162`、`sim/deep/finance.ts:30`、`sim/deep/tech.ts:27`、`sim/deep/ads.ts:523` |
| A2 | 本部沒有 `today.wx`（只在 `step.ts:590` 寫）→ 事業拿不到天氣 | 同上 `GCtx.weather` |
| A3 | `finBizGateOf` 讀本部自己的 `finance`／`inspections`（空的）→ 旗下商場的逾期、重整、稽查擋不到 | `shared/src/game/deep/financeRules.ts:69-82`、`sim/ventures.ts:98`、`client/src/screens/GroupHome.tsx:435` |
| A4 | 本部做 `buyMallLand`：錢花掉、`owned` 寫在本部的 `site`，下次 `refreshHq` 用商場的 site 蓋掉；商場照付地租 | `sim/deep/estate.ts:121-142`、`mallService.ts:1149-1150` |

**修法**
- A1、A2：`mallService.refreshHq`（約 1116）彙整過半商場**最近一份日報**的來客組數與客群、天氣取總部所在商場，存進 `s.hq` 的新可選欄位；`hqRollover` 在 `venturesDaily` 前寫進 `s.today`。**欄位要加進 `refreshHq` 的 `sig`**，否則不會存檔。先 Grep `DailyReport` 確認欄位名。
- A3：`refreshHq` 逐座用該商場自己的 tick 跑紀錄類檢查，缺項字串（附商場名）存 `s.hq.gate`；`finBizGate` 併入。
- A4：本部買／賣地要指定一座 **100% 持股**商場（`hq.wholly`）；錢在本部扣，用 `at_tick` 信件改那座商場的 `site.owned`；本部不寫自己的 `site.owned`。守恆測試放 `estateLand.test.ts`。
- 收尾：Grep `sim/deep/` 的 `s\.(today|reports|localRep|members|shops)`，逐一確認本部上有值；結果記在 `group-holding-plan.md`。
- 測試：`server/src/holdinghq.test.ts` 加「兩座過半商場 → 金融卡數成長」「不良紀錄擋門檻」「買地後重新同步仍是自有」。跑 `financesweep`、`techsweep`，結論寫 `balance-report.md`。

已核對沒問題：本部和旗下商場算關係企業（不能互保互貸）；本部可通過 `assertInWorld`。

## B. 文件與記憶對齊 ✅ 2026-12-03
- `docs/group-holding.md` 標頭改「已實作並部署」。
- 全 `docs/` 的「尚未部署」改已部署（2026-12-03）：roadmap-phases（約 20、26、117、144、154、215、234、376、575 行）、delegation、group-world、fiction-world、venture-jv、floor-open-plan。
- roadmap-phases：約 288 行「6.2、6.3、6.6 未做」刪；約 522 行「6.3 未做」改已做；資金路徑「十條」改現況（數 `equity.md`，應為十二條）。
- floor-open-plan「旗標預設關」錯：2026-11-30 起全服開放（`mallService.ts:2625`），拆除重建 12-03 已移除。
- **文件寫未做、其實已做**：選舉案／玩家互搶／聯合投標／事業間委託／公會／NPC 得標名聲（`group-interaction.md` 55–212 行舊段落）、合資（約 172、174 行）、玩家放款（`finance.md` 5、70 行）、集團授權（`venture-staffing.md`）、藝人第二專攻（`venture-talent.md` 123–124 行）、證券所得稅（`group-ma.md` 147 行）、`roadmap-extensions.md` 股市／IPO 敘述。
- **下方「不做」的項目**在各原文件標「不做（2026-12-03）」。
- CLAUDE.md：測試數量改一致（約 196 檔、2167 項）；venture-finance 到 8.2；group-holding 改完成；venture-jv 改 J1–J3 已實作；「舊玩家與沒開集團一切照舊」註明已被控股公司定案取代；文件清單加 `next-plan.md`。
- 記憶 `group-holding-redesign.md` 改成已完成。

## C. 金融業收尾 ✅ 2026-12-03

> 瀏覽器實走（獨立 DB）：開承保／放款、借款、提前還款、向玩家保險公司投保、本部買地、管理室分頁。理賠與逾期靠事件觸發，沒有在畫面上走到（單元測試有）。C3 實際問題是集團估值整個漏算事業，已修。
文件：`docs/venture-finance.md` 只讀 8.1b、8.2 交接段。
- **C1 管理室「金融」分頁**：API 已有（`routes.ts:1609` `/api/admin/insurance`、`:1613` `/api/admin/lending`）。仿 `client/src/admin/MarketTab.tsx`，掛在 `admin/Console.tsx:18,42,163`。同分頁加**各集團事業細項**唯讀表（管理室目前看不到事業；需一支 `requireOverseer` 的唯讀 API）。
- **C2 兩帳號實走**（A 修完才做）：鏡像開獨立 DB 伺服器：開金融業 → 投保 → 理賠 → 借款 → 還款 → 逾期；每步截圖，問題當場修。
- **C3 點數負債併入估值**：先 Grep `card.liab`／`liab` 確認事業估值是否已扣；沒扣才扣，補 `financeCard.test.ts`。

## D. 股市階段 9.1–9.4 ✅ 2026-12-03（全套測試 2219 項，僅 `worldctl` 天氣到期一項滿載偶發、單獨跑會過；瀏覽器看過指數基金列表與明細，限價簿呼値列未實走）
規格與預設值：`docs/roadmap-phases.md` 514–557 行（採預設 1、2、3、4、7）。
入口：`shared/src/game/market.ts`、`market/{engine,stocks}.ts`、`server/src/world/{market,book,ipo,reit}.ts`、`shared/src/game/{securities,tax}.ts`、`client/src/components/finance/Market.tsx`、`components/IpoPanels.tsx`。

- **D1 呼値** ✅（2026-12-03）：**100 股單位取消**（玩家集團／商場總股數只有 10,000，一手＝1%、數億圓；使用者決定全部維持 1 股交易，持股不遷移）。呼値表在 `shared/src/game/tickSize.ts`（≤3,000：1 圓；≤5,000：5；≤30,000：10…）；套在 40 檔價格引擎、漲跌停、玩家集團限價單（買單往下、賣單往上；舊掛單撮合前就近調整、預扣不動）。
- **D2 虧損扣抵** ✅（2026-12-03）：公司端（法人投資損益併入年度決算、虧損結轉）原本就有；補的是個人：同一遊戲曆年的投資損益與配息相抵、當下多退少補（`invTaxStep`、`inv_tax_years`）。自行認定：不跨年結轉（定案寫「當年度」）；REIT 分配與商場股利不納入通算。
- **D3 ETF** ✅（2026-12-03）：`e:all`、`e:def`，年費從淨值扣（沒有新資金路徑，`equity.md` 不用改）；只開放個人；24 種子持有一年平均 −1.5%～−3.1%。自行認定：第二檔選防禦型；公司資金不能買。
- **D4 價格衝擊** ✅（2026-12-03）：見 `stock-market.md`。自行認定：流動性用固定金額分三級（不用成交量占比，玩家量太小）；上限小於來回手續費，操縱不可能獲利（算式與 `impact.test.ts`，沒有另跑 sweep）。

## E. 舊遺留
- **E1 樓層收尾** ✅（2026-12-03）：選 2 格大店時在 `BuildSheet` 畫出併完後的平面圖（`screens/SpanPreview.tsx`），可挑要併哪個空格；視窗本來就是底部抽屜，另把窄螢幕的業態卡片改成按鈕獨立一列。桌面與 375px 看過。招商簽約的併入格仍自動挑。
- **E2 揭露與 TOB 補完** ✅（2026-12-03，見 `group-ma.md` §4.7 末；自行認定：內部人＝管事的人與成員，≥20% 股東不算——否則大股東無法應賣；決算／IPO 前後禁止期不做）：持股揭露、內線禁止期、TOB 賣方課稅。`group-ma.md` §4.7「這版沒有」、§4.8、§11；`server/src/world/{tob,book}.ts`、`shared/src/game/{tob,ma,securities}.ts`。
- **E3 防衛與反壟斷**：毒藥丸、白衣騎士、買回、延長／提價、反壟斷。`ma.ts` 已有 `antitrustVerdict`、`nextTenderState`。市占預設＝收購者控制的商場＋目標集團過半商場的同主力業態營收占比。分三個 commit：防衛 → 反壟斷 → 收購方擴充（商場／NPC 當收購方要新帳本，先寫設計進文件再做）。
  - ✅ 防衛（提價、延長、毒藥丸、白衣騎士）、反壟斷（2026-12-03）。⏸ 收購方擴充：和「法人表決權不做」衝突，設計與建議寫在 `group-ma.md`，等使用者決定，先往下做。
- **E4 授權與租賃** ✅（2026-12-03；「無」等級只是畫面隱藏樞紐、尚未用瀏覽器看過，併入 F3 一起看）：授權「無」等級＋待核准推播（`permissions.ts`、`services/push.ts`、`Delegation.tsx`）；招商協商小決策（不處理採預設，**不改租金與翻新平衡**）；NPC 商場可投保（先查 `world/npcActor.ts` 的錢從哪來；等於系統資金流向玩家，要上限、先改 `equity.md`、寫守恆測試）。

## F. 小缺陷與驗收
- ✅ **F1** 影城排片下拉看不到自製片（`venture-talent.md` 約 129 行；`FacilityOps.tsx`）。
- ✅ **F2** （只改上限，旅館損益不受影響故未跑 sweep）旅館觀光客加成仍是舊公式（上限 4%，設計 2.5%；`venture-hotel.md` 約 618 行）：以設計值為準，跑 `hotelsweep`。
- ✅ **F3** （順手修：標案開標日印成內部日序號、集團首頁按鈕蓋住主選單、標案卡顯示事業代號）補看畫面並修：IPO／TOB 面板、地方標案標籤、能源與物流 677px（`group-ma.md` 約 143、159；`mall-site.md` 約 381；`venture-energy.md` 約 635 行）。
- ✅ **F4** 熟客依站點分布跑機器人驗證；股市 v2 觀察（唯讀複製正式 DB 到 scratchpad）。結論寫 `balance-report.md`。

## G. 事業深度補完（每個事業獨立 session）
共通：先讀 `venture-deep-framework.md`＋該事業文件的「實作紀錄／交接」與缺項段；新內容要進 Pixi 場景並附截圖；改數字跑該事業 sweep。每包動工時先列子項清單，每子項一個 commit。

| 包 | 內容 | 文件位置 |
|---|---|---|
| G1 廣告（最大，分數個 session） | 僱人 → 套餐 → 受眾定向 → 公益檔 → 災害／駭客事件 → 年度獎 → 地區擴張 → M6／M7 | `venture-ads.md` 約 600–665 行 |
| G2 能源畫面 | 事件場景動畫、點場景物件操作、拖曳設定蓄電時段 | `venture-energy.md` 約 591、604、635 行 |
| G3 能源後期 | rank 6、VPP（含 `r_vpp`）、集團內供電（`groupSupply`，要動框架）、ESG、同業比較 | 同上 約 631–635 行 |
| G4 旅館 | 商務型平衡（與度假型差 25% 內）→ 科技 12 項 → H 連動 → 回覆評價、OTA 應收款、部門損益 | `venture-hotel.md` 約 707、800–836 行 |
| ✅ G5 物流 | 冷藏倉數值 → 營業所間轉運 → 內部運量保留（要 `ventureFx` 掛點）→ 應收帳款與倒帳 | `venture-logistics.md` 約 633、654、672 行 |
| ✅ G6 藝人 | 設施可賣 | `venture-talent.md` 約 124 行 |
| ✅ G7 藥妝 | 虛構企業登記簿（`companies/pharma.ts`，過 `validateRegistry`）、文案池（AI 產出要審）、物流冷鏈協同、金融醫療險協同 | `venture-pharma.md` 74–78 行 |
| ✅ G8 跨區標案（核對：早已做好，只修文件） | 選舉案與共同企業體擴到全國發案方；注意決定性抽選（新類型放尾端、不改既有結果） | `mall-site.md` 約 374–381 行 |
| G9 跨商場事業互動 | 對外承運、看板網路、旅行社套票；要跨商場服務、`at_tick` 信件、關係企業禁止、零和守恆。先寫設計進文件再做 | `ventures-stage4.md` 20、29、61 行 |
| ✅ G10 不動產 × 飯店協同 | 仿現有私鐵協同（`sim/ventureKit.ts:163-169`）；加成要有上限，跑 `estatesweep`、`hotelsweep`；原「等旅館層定案」的理由已過時，更新 `venture-synergy.md` 15、60 行 | `venture-synergy.md` |

停車費**早已做好**（`facilityOps.ts` 的收費模式）：`facilities.md` 約 19 行是過期文字，併入 B 清掉。
海外地圖＝**超大後期**（只預留 `country` 欄位），不排進本計畫，原文件維持此標示。

## 不做（2026-12-03 定案）
股市 9.5 融資、9.6 放空、9.7 排行；4 格大店；NPC 版事業、機器人自動開事業、NPC 集團當買方或專屬買賣行為；公會共同採購與投票、玩家私下協議、集團內移轉計價；股東聯盟掌權、依事業分別授權、章程／增資議案、法人表決權；REIT 掛單簿與租約分批、事業分拆上市、玩家集團併入指數；合資追加出資、NPC 夥伴、人力派遣合資；日本法規未涵蓋項目；地圖市區町村層級；股價受事業影響（玩家可自行操縱獲利）；招商平衡再調。

## Verification
- 每包：鏡像跑 typecheck＋受影響測試；每個大段收尾跑一次全套（`overseer.test.ts` 滿載偶爾逾時，單獨跑會過）。
- 畫面類：鏡像起獨立伺服器，內建瀏覽器看桌面與 677px，附截圖。
- 規則或數字有改：跑對應 sweep，寫 `balance-report.md`。
- 上線由使用者做（Ubuntu：`npm run build:client`＋`sudo systemctl restart coidle`）。

## 交接（2026-12-03）
已完成並 commit：A–F、股市 9.1–9.4、G10、G6、G7、G8（核對早已做好）、G5、G4-1（商務型平衡）、G4-2（旅館科技 12 項）。
剩下，照順序：
1. G4 其餘：H 連動（`venture-hotel.md` 的 H 節）、回覆評價、OTA 7 日應收款（做法可仿 `settleReceivables`）、月財報部門損益；科技的回本天數沒量（`hotelsweep` 的機器人不研發）。
2. G2 能源畫面、G3 能源後期（`groupSupply` 要動框架）。
3. G1 廣告（最大）。
4. G9 跨商場事業互動（先寫設計進文件）。
注意：工作區的 `ShopSheet.tsx`、`step.ts`、`data.ts`、`ledger.ts`、`shopUpgrade.test.ts` 是別的 session 未提交的修改，不要動、不要 add。
