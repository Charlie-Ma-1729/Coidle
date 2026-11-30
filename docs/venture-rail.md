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

### 路線圖（2026-11-30 補）
側視場景無法直觀表示路線，所以事業頁最上面改成**路線圖**（共用日本地圖 `GeoMapView`，近畿特寫），側視場景降為「沿線實景」。
- 固定一條虛構路線（`RailMap.model.ts` `ROUTE`：湊町→昭和橋→梅北→千里台→洛南→洛東→大津浜→近江平→湖北，9 節點，大阪→京都→滋賀；站名虛構）。軌道蓋到第幾節就畫到第幾節；車站依 `stationBoundaries` 擺在節點上，沒設站的節點只是小點。
- 營運區間青色實線，施工中的區間與車站黃色虛線（標進度％），列車是沿線來回跑的像素小火車（`mover: "train"`，速度隨班次密度；颱風停駛時不動並轉警示色）。自家商場是金星，簽了契約用虛線連到最近的車站。點車站看估計客流（越後面越少）。
- 視角自動框住已蓋的路線（`viewOf`），路線越短放大越多。共用地圖新增 `train`／`station` 圖示（`pixelmap.ts`）。
- 驗收截圖：`map-desktop.jpg`、`map-mobile-677.jpg`；測試 `RailMap.model.test.ts`。
- 之後：站前土地開發與不動產會用同一條路線；路線要變成可選（多條、玩家自選走向）時再擴充。

## 四、平衡（railsweep）
- 合理配置 ROI 約 31–53%；蓋過頭（利用率 <50%）與蓋不夠（運能不足）都較差；運賃 >1.2 無增益；班次密度為取捨；契約小幅為正。
- 第一版太賺（ROI 70–120%、利用率 25%）已調降需求並調高運能成本。
- 待觀察：事業出售溢價洗錢（見 `venture-jv.md`）。

## 五、之後
不動產開發（階段 5 ②）、沿線開發（站前土地與商場聯動）、REIT 證券化（階段 6）。
