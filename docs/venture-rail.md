# 私鐵・沿線開發（`kind: "rail"`）

階段 5 ①。集團事業，開辦費 ¥30,000,000、商場等級 ≥6。第一版＝**站前導流契約**：蓋區間、車站、編成，載通勤客與行楽客，簽約換商場客流加成。

## 一、規則（`shared/src/game/rail.ts`）
- 資產：區間 tracks（¥6M、工期 20 天）、車站 stations（¥3M、12 天）、編成 trains（¥5M、6 天）。數量上限隨商場等級；車站 ≤ 區間＋1、編成 ≤ 區間×2。同時施工最多 3 件。
- 需求：通勤客依車站遞減（每多一座 ×0.88），平日多；行楽客有季節係數、假日多。運能＝編成×班次×單趟載量，班次 疏 8／標 12／密 16 趟，成本 ×1／×1.25／×1.6。
- 運賃認可制：倍率上限 ×1.2，再高沒有增益。專攻通勤或行楽才有單價加成。
- 颱風（暴風時數 ≥6）停駛一天，施工中的案子工期 +1 天。
- 站前導流契約：不簽／標準 +1.5%（¥6,000/日）／加強 +3%（¥15,000/日），`stationTraffic` fx，依車站數打折，**和其他客流加成共用上限 +4%**。只有通車營運中才生效。
- 中止施工退 50% 工程款；賣出資產只拿回 20%／20%／25%。

## 二、實作對照
- 規格：`shared/src/game/rail.ts`、`deep/rail.ts`；伺服器 `server/src/sim/deep/rail.ts`（`build/cancelBuild/setService/setContract`，施工佇列存在 `deep.rail.queue`）。
- 商場客流：`server/src/sim/state.ts` `trafficMult` 乘 `fx.stationTraffic`。
- 畫面：`client/src/screens/deep/RailScene.tsx`（工程與營運面板）、`RailStageView.tsx`、`RailStage.ts`（Pixi）、`RailStage.sim.ts`（純邏輯可測）。
- 測試：`rail.test.ts`、`server/src/railDeep.test.ts`。平衡：`server/src/bots/railsweep.ts`。

## 三、畫面（驗收截圖）
Pixi 場景：天空日夜、天際線、軌道（施工中虛線＋吊車＋進度條）、車站與月台乘客、列車依班次來回、平交道事件閃燈、雨／颱風與停駛告示、契約商場光暈。
`docs/venture-rail-shots/`：`desktop-panel.jpg`、`mobile-677.jpg`。已確認：發包／中止／班次切換可用；集團首頁⇄事業頁切換 4 次場景正常、無 Pixi 錯誤（主控台只有本機鏡像的 ws／service worker 雜訊）。

## 四、平衡（railsweep）
- 合理配置 ROI 約 31–53%；蓋過頭（利用率 <50%）與蓋不夠（運能不足）都較差；運賃 >1.2 無增益；班次密度為取捨；契約小幅為正。
- 第一版太賺（ROI 70–120%、利用率 25%）已調降需求並調高運能成本。
- 待觀察：事業出售溢價洗錢（見 `venture-jv.md`）。

## 五、之後
不動產開發（階段 5 ②）、沿線開發（站前土地與商場聯動）、REIT 證券化（階段 6）。
