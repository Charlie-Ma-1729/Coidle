# 現行設定速查（2026-12-06）

只列「現在是什麼」與在哪裡改。細節看 `INDEX.md` 指到的文件。

## 時間與模擬
- 1 tick＝5 遊戲分；1 日＝288 tick；`TIME_SCALE=6`（真實 4 小時＝1 遊戲日）；遊戲時鐘固定 UTC+9。常數在 `shared/src/game/data.ts`。
- 引擎只認 tick、同 `(seed, tick)` 同結果。落後的商場以 1/2/3/6× 追趕；暫停＝落後。跨商場效果用信件 `at_tick`。

## 總開關（目前都開）
| 開關 | 位置 | 關閉時 |
|---|---|---|
| `SITE_FEATURE.enabled` | `shared/src/game/site/assign.ts` | 不能選站／搬遷，清掉位置與地租 |
| `GROUP_HOLDING.enabled` | `shared/src/game/holding.ts` | 集團控股公司不出現、指令拒絕 |
| `TALENT_MEDIA.enabled` | `shared/src/game/deep/talentMedia.ts` | 藝人作品不產生、不能首發或上架（`talent-media.md`） |
| `BRAND_ENTRY.enabled` | `shared/src/game/brandEntry.ts` | 事業的自有品牌不能申請進駐商場（各事業另有 `BRAND_ENTRY.kinds`） |

## 成長與經濟
- 升級門檻 `LEVELS`（`data.ts`）：累計營收 L2 9,000 萬、L3 3.2 億、L4 7.8 億、L5 25 億、L6 65 億、L7 140 億、L8 280 億（設立集團／IPO 45 億）；人氣均值 48→60。
- 勤勞機器人實測（2026-12-06 新門檻，300 天）：L2 d30、L3 d57、L4 d87、L5 d168；L6 以上推估約 d350／680／1,290。真人約為機器人天數的 65–75%。
- **目標（2026-12-06 使用者定）**：商場 Lv8 約第 1,000 遊戲日；各事業最高階 800–1,200 天。進行中，見 `handoff-1000day.md`。
- 商場最高 Lv8。廣告 6／7 階、旅館 S7、物流 P7／P8 已改成 Lv8（2026-12-06，原本要 Lv9–10 升不到）；旅館 S6／S7 間夜 13,000／18,000；能源資格 5／6 要 Lv7／Lv8；藥妝店、物流中心／取貨櫃站、食品工廠／櫃位的上限改到 Lv8 才滿。事業到頂天數見 `balance-report.md`「事業成長天數」。
- 商場成本旋鈕 `ECON`（`economy.ts`）：起始資金 400 萬、每日固定開銷 12 萬起。
- 標價超過參考價 ×1.2 客人嫌貴（`PRICE_TOLERANCE`）；最佳倍率就是 ×1.2。
- 地租 `SITE.rentBase`＝1.8M、`rentExp`＝1.8（`site/site.ts`）。

## 事業
- 12 種：staffing、logistics、hotel、ads、energy、rail、estate、talent、pharma、tech、food、finance。深度模擬在 `server/src/sim/deep/<kind>*.ts`，規則在 `shared/src/game/deep/`。
- 規模旋鈕 `VENTURE`：單位價值 ×12、資產上限 ×3、開辦費 ×2.5。金額一律用 `vScale`／`vCap`。
- 收入係數 `VENTURE_REV`（調賺錢速度優先動這裡）：物流 0.9、飯店 1.4、電力 1.8、廣告 3.0、私鐵 1.7、不動產 2.0、藝人 1.0、藥妝 1.12、科技 1.45、食品 1.3、金融 2.3。
- 目標：起步回收 150–250 遊戲日；滿規模日利潤約 L5 商場的 120–200%。
- 事業自有品牌可進駐集團持股 ≥1 股的商場（雙方議價 ±30%、24 小時）：店面＝外食、藥妝／美妝／診所、取貨門市（影印・郵務）、補習班；設施營運商＝旅館／膠囊（飯店）、活動場地（藝人）、會議中心（派遣）。旋鈕在 `ENTRY`（`brandEntry.ts`）：店面營運費率依業態、設施營運費 10%／客單價 ×1.25／開辦費 20%。同時進駐上限在 `entryProviders.ts`。細節 `venture-food.md`、`facilities.md`；驗證 `server/src/bots/entrysweep.ts`。
- 每個事業要有自己的決策、事件與風險、成長線、與商場互動、取捨、報表、**Pixi 動態場景（附瀏覽器截圖才算完成）**。

## 集團
- 集團是獨立公司（股東、集團庫、總部、時鐘）；事業跑在不對外的「本部」資料上（`malls.hq_group`），商場只是旗下事業。規格 `group-holding.md`。
- 個人與集團第 5 座起開辦費遞增。

## 金流與守恆
- 錢進出商場的合法路徑清單在 `equity.md` 原則 4；新增路徑要先改清單並寫守恆測試。
- 股市交易單位 1 股、呼値見 `tickSize.ts`；指數基金 `market/etf.ts`；價格衝擊 ±0.5% `market/impact.ts`。

## 權限
- 掌權者：持股過半的實際控制人 → 股東會選任者 → 創辦人（`authorityOf`）。
- 經營商場需持股 ≥1 或集團身分。被授權限制的成員：遊戲指令走 `permGate`，跨商場 API 走 `assertDelegated`（`routes.ts`）。

## 安全（改 API 時必守）
- 權限與路由判斷用 `req.routeOptions.url`，**不可用 `req.url`**（百分比編碼可繞過）。管理 API 一律放在 `/api/admin/` 底下。
- 外部輸入經 `shared/src/game/inputGuard.ts`（HTTP `preValidation` 與 `applyCommand`）：原型鏈鍵名與非有限數字拒收。用玩家字串查物件表時仍要確認查到的是自己的項目。
- 字串轉數字後用 `Number.isInteger` 或 `!(x >= min)` 檢查（`NaN` 會通過 `x < min`）。
- `trustProxy` 只信任本機 nginx（`app.ts`）。
- 撤退／清算／出售／估值的設施價值一律走 `ventureAssetValue`（`jvValue.ts`），回收價值不可高於實際花費。
- 回歸測試：`server/src/{admin.bypass,inputGuard,ventureResale}.test.ts`。

## 町聲集團與事業帳號（2026-12-24）

- 有經營權的人在「我們的帳號」可切換成集團或事業帳號發文、回覆、換頭像橫幅（代號 `g:<商場>`、`v:<商場>:<事業>`）。每個帳號各自 2 小時一則。
- 發文不用選類型：公開前由 AI 自審順便分成宣傳／公告／道歉／閒聊（AI 不能用時用關鍵字猜，猜不到算閒聊）。
- 主貼文加集團品牌分數（宣傳 0.2、公告 0.3、道歉 0.2、閒聊 0.1）；事業宣傳另給該事業約一天 ×1.02 營收（出狀況時不加）；集團宣傳給旗下商場 ×1.01 客流。

## 町聲玩家回覆審核（2026-12-24）

- 回覆與引用只過關鍵字（共用不當字眼＋`REPLY_BLOCK`），送出即公開，不花 AI 審查；要下架由管理室做。主貼文仍由 AI 自審。

## 町聲吵架的營運影響（2026-12-24）

- AI 判定是吵架時：雙方帶上「風向」兩天。街坊挺的一方客流 ×1.03、口碑 +0.5、每日評價星等偏高；不挺的一方客流 ×0.97、口碑 −0.8、星等偏低；都不挺各 ×1.01、−0.4。
- 每座商場每天最多一次；同一人的兩座商場互吵不算。
- 居民照不同立場留言、發文質疑或力挺（町聲與店內氣泡），被質疑的一方另多一則可回應的網路評價。

## 町聲頭像與橫幅（2026-12-24）

- 週刊町角：`openai/gpt-image-2`（quality high）各一張，開機後優先生成（約 US$0.4）。生圖失敗後同一個模型 6 小時內不重試。
- 居民：`black-forest-labs/flux.2-klein-4b`，一張切 4 個頭像（2×2，最多 32 張）、橫幅共用 12 張；每天最多 4 張，約三成居民維持預設。全部生完約 US$0.6。
- 玩家可上傳（200KB 內，前端裁切縮小），AI 看過才公開；管理室可下架。
- 生圖走同一個 `AI_BUDGET_USD`，不佔文字內容的單日額度；失敗後 6 小時內不再試。町聲的文字呼叫不再受 `AI_DAILY_CALL_CAP` 限制。

## 水軍規模與匿名追查
- 水軍分零星／一般／鋪天蓋地（`TROLL_SCALES`，`shared/src/game/undercurrent.ts`）：價格 ×0.5／1／2.2、效果 ×0.6／1／1.6、被查到機率 ×0.5／1／2.2。
- 追查匿名貼文隨時可委任（沒人攻擊也收費），12 小時後回報；同一時間只能有一件在查。
- 商場改名：費用 ¥1,000,000 × 商場等級，改完 7 天（真實時間）不能再改（`MALL_RENAME`，`shared/src/game/data.ts`）；管理室改名不受限。
- 町聲：官方帳號發文冷卻 2 小時（真實時間，`SOCIAL.postCooldownMs`）；貼文旁的「幾分鐘前」用遊戲時間顯示。
