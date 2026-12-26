# 文件索引

開工順序：`CLAUDE.md` → 本索引挑一份 → 只 Grep 需要的章節。總設定看 `settings.md`。**程式是唯一的數值來源**；文件與程式不一致時以程式為準，順手修文件。

「大」＝超過 20KB，先 `Grep ^#` 再用 offset 讀。

## 總覽
| 文件 | 內容 |
|---|---|
| `settings.md` | 現行設定速查：時間、成長、經濟旋鈕、事業、金流、安全 |
| `next-plan.md` | 目前待辦、待使用者決定、明確不做 |
| `handoff-1000day.md` | **進行中**：商場與事業約千天到頂的訴求、現況、做法、守則 |
| `concept.md` | 概念定位 |

## 商場
| 文件 | 內容 |
|---|---|
| `calendar.md`／`weather.md` | 日本日曆／天氣 |
| `japan-law.md` | 稅、稽查、法規 |
| `government.md` | 政府財政與政策：國庫、季預算、建設、公債、納稅信用（2026-12-26 定案，未實作） |
| `horse-racing.md` | 競馬：事業、賽程、馬券、轉播（2026-12-26 定案，未實作） |
| `government-tenders.md` | 特許競拍與政府標案詳細設計（2026-12-26 定案，未實作） |
| `supply.md` | 供應商、補貨、倉儲、供應衝擊 |
| `regulars-patrol.md` | 熟客、會員點數、巡店 |
| `regional-regulars.md` | 常客地區化、店名 AI 評分、共營加成、統一補貨預算、事件顯示實際供應商 |
| `workshop-play.md` | 研發工坊與科技立項 |
| `tech-leasing.md` | 科技樹、招商 |
| `facilities.md` | 停車場、影城等大型設施 |
| `floor-open-plan.md`（大） | 樓層空地化、大店 |
| `mall-site.md`（大） | 商場位置（站前）、地租、天災、地區參數 |
| `finance.md` | 商場貸款、營業中斷險、重整 |
| `bankruptcy.md` | 破產與商場重開（已實作未部署，§13 實作紀錄） |
| `goals-achievements.md`／`content-expansion.md` | 目標成就／業態擴充 |

## 跨商場、股權、金融市場
| 文件 | 內容 |
|---|---|
| `cross-mall.md` | 時間軸、名錄、賽季、聯名、貿易、搶客、NPC |
| `undercurrent.md` | 暗潮湧動：名譽、水軍、商戰（已上線） |
| `rowdy-response-plan.md` | 鬧場改版：持續狀況、報警、規模分級（已實作） |
| `frontend-community-plan.md` | 入口改版與虛擬社群「町聲」（已實作） |
| `undercurrent-regional.md` | 暗潮湧動的地區規定對照（都道府縣暴排條例） |
| `virtual-players.md` | 虛擬玩家／假集團（真實模擬，取代 NPC 公式）：破綻盤點、資料模型、機器人控制器、數量、金流、效能、分期（第一版已實作，未部署；見文末實作紀錄） |
| `equity.md`（大） | 股權、股利、撤資、**資金路徑清單（原則 4，改金流前必讀）** |
| `group-ma.md`（大） | 持股門檻、IPO、限價簿、REIT、TOB、股東會、法人投資 |
| `stock-market.md`（大）／`market-news.md` | 股市引擎與買賣規則／消息庫 |

## 集團與事業
| 文件 | 內容 |
|---|---|
| `group-holding.md` | 集團控股公司（現行的集團架構） |
| `group-inactive-holders.md` | 長期未上線股東與股利（設計提案，待使用者決定，未實作） |
| `group-membership.md` | 集團共用會員（持股過半商場共用回饋率與會員，點數負債記發行店） |
| `group-world.md` | 集團世界原則（掛在商場上的舊制部分已被控股公司取代） |
| `delegation.md` | 授權與核決 |
| `venture-deep-framework.md` | 事業掛點與檔案所有權（新增／改事業先讀） |
| `venture-style.md` | 事業畫面風格（必須有 Pixi 場景） |
| `ventures-stage4.md` | 通用事業框架 |
| `venture-staffing.md` | 人力派遣 |
| `venture-{logistics,hotel,ads,energy}.md`（大） | 各事業規則＋實作紀錄 |
| `venture-{rail,estate,talent,pharma,tech,food,finance}.md` | 各事業 |
| `venture-synergy.md`／`venture-jv.md` | 事業協同／合資 |
| `venture-transit-card.md` | 私鐵交通卡與點數互通（已完成並部署；文首有完成度總表與待辦） |
| `offline-prefs.md` | 離線時客訴／評價／法律糾紛的細部自動處理設定（已完成，未部署） |
| `group-interaction.md`（大） | 標案、事業間委託、聯合投標、公會、事業出售 |
| `fiction-world.md` | 虛構企業登記簿、選舉日程 |
| `talent-roster.md` | 藝人名冊內容池 |

## 平衡、維運、畫面
| 文件 | 內容 |
|---|---|
| `balance-report.md`（大） | 機器人模擬紀錄；先讀開頭「速查」 |
| `overseer.md`／`accounts-admin-onboarding.md` | 管理室、追蹤器、稽核、帳號、引導 |
| `ai-content.md` | AI 內容生成與預算 |
| `stage-ui-dev.md`／`stage-ui-feature-map.md` | 主畫面開發、功能位置 |
| `geomap.md` | 共用日本地圖 |
| `future-industries.md`（大） | 未來產業提案（未做） |
| `roadmap-extensions.md` | 新玩法必守的不變量 |
| `deploy/README.md` | 部署 |
| `security-review.md` | 資安檢視（2026-12-17）：公開網址前的風險、必做清單、需決定事項 |

## 程式在哪（先看這裡，不要整棵樹搜尋）
| 要找什麼 | 位置 |
|---|---|
| 常數、業態、升級門檻 `LEVELS` | `shared/src/game/data.ts` |
| 成本與事業規模旋鈕 | `shared/src/game/economy.ts` |
| 商場模擬（每 tick、日結、升級） | `server/src/sim/step.ts`；指令 `commands.ts` |
| 招商／改裝繼承／科技 | `server/src/sim/{leasing,chainStore,tech}.ts`、`shared/src/game/{convert,tech}.ts` |
| 事業規則／模擬／畫面 | `shared/src/game/deep/`／`server/src/sim/deep/`／`client/src/screens/deep/` |
| 遊戲內功能入口（分頁要同時改兩處） | `client/src/ui/hubs/GameHubs.tsx` `HUB_TABS`＋`client/src/ui/reveal.ts` `FEATURES` |
| 平衡機器人與掃描 | `server/src/bots/`（`run.ts`＝`npm run sim`、各事業 `*sweep.ts`；用法寫在檔頭） |
| 管理室 | `client/src/admin/`、`server/src/services/{adminViews,balance}.ts` |
| Windows 驗證鏡像 | `scripts/mirror.ps1` |

`img/`、`stage-ui/`、`*-shots/` 是截圖，不要讀。
