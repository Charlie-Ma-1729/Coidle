# 藝人經紀事務所（talent）：階段 7.1 第 1 步

> 狀態（2026-12-01）：**第 1 步完成**——通用層＋歌手＋聲優（專攻槽 1）。第 2–6 步見文末「交接」。
> 路線圖：`roadmap-phases.md` 階段 7.1；名冊內容：`talent-roster.md`；畫面風格：`venture-style.md`；掛點：`venture-deep-framework.md`。

## 定案的設計
- 開辦 Lv6；開辦費基準 ¥6M（登記時 ×scale×openMult ＝ ¥180M）；開辦後送 1 間練習室。
- **專攻槽 1（約定 13）**：歌手或聲優擇一（`setSpecialty`），有簽約藝人時不能改。第 2 專攻槽、專精度、多角化成本在第 2 步。
- **藝人屬性**：人氣 pop、實力 skill、素質 pot（實力上限，徵選時就看得到）、體力、士氣、忠誠；另有合約到期日（360 天）。
- **徵選**（`audition`）：三種等級（公開徵選／星探推薦／挖角名單），每次從名冊專攻領域抽 3 位（排除已簽約）；同一個人同一等級的數值固定（`candOf`，由 id 雜湊決定），所以簽約前後是同一個人。簽約金 `askOf(pop, pot)`。
- **檔期（案子）**：`JOBS` 共 10 個（歌手 5、聲優 5），開案時定下品質係數 q（實力、士氣、體力、錄音室、決定性小亂數），之後每個工作日領 `perDay × popMult(pop) × q × 報酬倍率`，做完加人氣。需要錄音室的案子受 `STUDIO_SLOTS`（每間 3 案）限制；音樂祭只在 7／8／12 月、新番動畫只在 1／4／7／10 月開案。
- **課程**（`lesson`）：歌唱／演技台詞／媒體應對，4 天，吃練習室名額（每間 2 位）；實力上限是素質，媒體課加人氣與士氣。
- **休養／衝刺**（`setPlan`）：閒置的藝人可休養（體力 +16、無收入）、一般（接小通告）、衝刺（小通告 ×1.5、體力與士氣慢慢掉）。體力 ≤ 8 倒下：案子中斷、強制休養 3 天、士氣 −10。
- **忠誠與離職**：士氣高忠誠慢慢升，士氣低忠誠掉；忠誠 < 30 有機率被挖走；合約到期不續（`renew`，剩 60 天內才能續）就離開；`release` 解約付違約金。
- **自動排檔**（`setAuto`）：閒置的藝人自動接期望報酬最高的案子；體力 < 40 自動休養、≥ 85 回一般。課程、徵選、簽約永遠要自己做（懶人玩家的收入就是少那一截，見平衡）。
- **設施**：練習室（藝人上限 = 3 + 2×間數，最多 16 位）、錄音室，用 `buildFacility` 買（不能賣；`lockLegacyAssets`）。
- **報酬倍率**（定價 `fee`）：略高於 1 持平（×1.1 約 +1%）、過 1 客戶砍案子、×1.2 以上沒增益、<1 虧——全面漲價不是最優解（與商場同一原則）。
- **事件**（spec.events，共 5 個）：週刊緋聞、爆紅、他社挖角、聲音嘶啞、音樂祭臨時邀約；走通用事業事件框架（預設選項逾時自動套用）。另有藝人層級的小事件（感冒、爆紅 +6 人氣、被挖角）寫進日誌。
- **對商場的影響**：第 1 步沒有（沒有 `fx`）。商場演出（`kind:"artist"` 活動場地）在第 6 步。

## 畫面（Pixi，沒有另開 Application 以外的東西）
`TalentStage.ts`：三個區＋休息室——
- **練習室**：鏡牆（反光）、窗外日夜、把杆、木地板；上課的人在鏡前擺動手臂；牆上小燈牌＝練習室數。
- **舞台**：LED 牆等化器（有人表演時狂跳）、聚光燈追著舞台上的人、人潮（粉絲數換算，最多 80 人）揮螢光棒、飄音符。
- **錄音室**：玻璃隔間、麥克風架、ON AIR 紅燈（有人在錄才亮並閃）、VU 表跳動。
- **休息室**：沙發上休養的人冒 z、倒下的有紅十字；每位藝人頭上有體力條（綠／黃／紅）與士氣圖示（愛心／烏雲）。
- 事件待處理時上下緣紅燈閃。獨立畫布用 `lifeBegin／lifeEnd／retireApp`；名冊 JSON（約 275KB）所以面板 `TalentPanel` 動態載入（`TalentScene` 是薄外殼），主程式不變大。
- 驗收截圖：`docs/venture-talent-shots/`（`scene-desktop.jpg`、`scene-mobile.jpg`、`panel-artists.jpg`、`panel-audition.jpg`）；事業頁↔集團首頁連續切換 4 次，主控台沒有 Pixi 錯誤、頁面上永遠只有 1 個畫布。

## 檔案地圖
| 層 | 檔案 |
|---|---|
| 規格與規則 | `shared/src/game/deep/talentSpec.ts`（VentureSpec）、`talentRules.ts`（型別、`TALENT`、`JOBS`、`talentDay` 每日模擬、`startJob`／`jobBlocker`）、`talent.ts`（`DeepModule` 動作清單） |
| 名冊 | `shared/src/game/talent/pool.ts`（`candOf`、`drawCands`、`askOf`；**不從 shared index 匯出**，server 與 client 以相對路徑 import） |
| 伺服器 | `server/src/sim/deep/talent.ts`（動作處理、`daily` 呼叫 `talentDay`） |
| 畫面 | `client/src/screens/deep/Talent{Scene,Panel,StageView}.tsx`、`TalentStage.ts`、`TalentStage.sim.ts` |
| 註冊 | `ventureSpecs.ts`、`ventures.ts`（`VentureKind`、`VenturesState`）、`economy.ts`（`VENTURE_REV.talent`）、`deep/index.ts`、`sim/deep/index.ts`、`screens/deep/index.ts`、`shared/src/index.ts` |
| 測試 | `shared/src/game/deep/talentRules.test.ts`、`server/src/talentDeep.test.ts`、`client/src/screens/deep/TalentStage.sim.test.ts` |
| 平衡 | `server/src/bots/talentsweep.ts` |

## 資金守恆
- 玩家支出（徵選、簽約金、課程、設施、續約、違約金）一律 `pay`＋記到 `s.today.fixed`；收入只有 `talentDay` 回傳的 revenue 進每日結算，沒有新增任何進出商場的資金路徑。測試：事業現金每日變化＝營收−成本＋折舊、商場現金不動、同 seed 同日同結果。
- 系統發放的收入（案子報酬）的上限：每位藝人每日最多一件案子；報酬倍率上限 ×1.2（過 1 還砍）；體力與錄音室檔期限制產能；人氣到 100 就封頂（增幅乘 `1 − pop/105`）。

## 平衡紀錄（`talentsweep.ts`，純規則兩年掃描，收入係數 `VENTURE_REV.talent = 1.0`）
調整過程：初版（係數 1.0、開辦費 ¥8M、固定費 ¥30k、底薪 ¥14k）滿配日利潤 23.6M 偏高、起步回收 451 天；調整為開辦費 ¥6M／練習室 ¥5M／錄音室 ¥10M、固定費 ¥22k、底薪 ¥11k、`popMult = 0.7 + pop/50`、人氣增幅 ×0.7、人氣上限衰減 `1 − pop/105`。

| 專攻 | 規模 | 玩法 | 投入（M） | 年 2 日利（M） | 回本（天） |
|---|---|---|---|---|---|
| 歌手 | 起步 5 人／2 室／1 錄 | 勤勞 | 452 | 5.5 | 229 |
| 歌手 | 中型 8／3／2 | 勤勞 | 659 | 10.0 | 187 |
| 歌手 | 滿配 15／6／3 | 勤勞 | 1,024 | 20.0 | 144 |
| 歌手 | 滿配 | 懶人（自動排檔、不上課） | 1,024 | 6.9 | 199 |
| 聲優 | 起步 5／2／1 | 勤勞 | 459 | 5.2 | 173 |
| 聲優 | 中型 | 勤勞 | 660 | 8.8 | 154 |
| 聲優 | 滿配 | 勤勞 | 1,020 | 17.1 | 127 |
| 聲優 | 滿配 | 懶人 | 1,020 | 12.8 | 132 |

- 目標達成：起步組合回收 170–230 天（勤勞）；滿配日利潤 17–20M（框架基準 10–20M）；日利潤隨規模單調上升；報酬倍率 ×1.1 約 +1%、×1.2 以上持平（`feeEffect`）、×0.8 掉三成。
- 已知的不平衡（刻意保留、需上線後觀察）：**懶人歌手小規模幾乎不賺**（起步 5 人年 2 日利 0.6M）——歌手案子體力消耗大、不上課實力不長；聲優案子輕、懶人也能賺。勤勞／懶人差距在歌手滿配約 3 倍。若上線後玩家抱怨，優先讓自動排檔也會報名課程（需要伺服器自動扣款的規則）。
- 起步日利潤約 L5 商場（≈6M/日）的 90%，滿配約 280–330%，略高於基準上限；後續第 2 步加入簽約洽談、挖角競爭與多角化成本後再回收。

## 已知限制（第 1 步刻意不做）
- 設施只能買、不能賣；專攻領域有藝人時不能改。
- 集團首頁的「政府標案」列顯示實例鍵 `talent`（事業沒有 `name` 時用鍵，不動產與私鐵同樣）——屬於 `TenderCard.tsx` 的顯示，不在本事業範圍。
- 新藝人只能從徵選來；沒有 NPC 事務所競爭、沒有續約洽談。
- 標案與事業間委託：沒有為 talent 設計標案類型（`tender/index.ts` 的種類表沒有它）。

## 實作紀錄／交接
第 1 步已完成並 commit。下一步（皆未做）：
1. **步驟 2 簽約洽談與續約**：重用招商流程（`regulars-patrol`／招商）；NPC 事務所挖角（要走 `world/` 伺服器層、信件 `at_tick`）；畢業與補人；**第二專攻槽、專精度、多角化成本**（`lineMult`／`multiLineFee` 已經在 `talentDay` 接好，第二專攻開了之後 `activeLines` 回傳兩條線就會生效；`TalentDeep.area` 要改成 `areas[]`）；設施可賣。
2. **步驟 3 團體搭配機制**：偶像團體、樂團（名冊已有 `groups` 各 30 組與 `band` 成員的角色標籤，見 `rosterSpec.ts` 的 `BAND_ROLE_TAGS`）；周邊／夾娃娃機聯名（IP 授權）。
3. **步驟 4 其他領域**：搞笑、模特、舞台劇、主持人，各為 `JOBS` 加一批案子＋事件；`Specialty` 型別與 `SPECIALTIES` 要擴充，`pool.ts` 的 `candOf` 目前只認 singer／voice。
4. **步驟 5 外部邀約與事務所 IPO**（接階段 6；伺服器決定性結算）。
5. **步驟 6 `kind:"artist"` 活動場地掛點**（`types.ts:951`，商場演出）、影城自製片。要加 `MallFx` 欄位或新信件類型時找主對話。
- 改規則的旋鈕：`talentRules.ts` 的 `TALENT`／`JOBS`；賺錢速度優先動 `VENTURE_REV.talent`。
- 名冊 JSON 很大：任何新檔案要 import `pool.ts` 都請走動態載入，不要塞進主程式。
