# 共用日本互動地圖（GeoMap）

> 狀態（2026-11-29）：**畫面已改成商場舞台的像素風**（見 `docs/venture-style.md`，該檔在 main，本分支未合併所以沒有）。元件、資料、測試、示範頁完成；尚未接進任何事業。物流（分區管理）、飯店溫泉（哪裡開飯店／挖溫泉）、電力（哪裡缺電／送電／蓋電廠）各自用資料驅動，不必改元件。地圖主視角是**全日本**，近畿只是特寫視角之一。

## 檔案
| 位置 | 內容 |
|---|---|
| `shared/src/game/geo/prefectures.ts` | 47 都道府縣（id、繁中／日文名、縣廳經緯度、JIS 碼）、八大地方、十個電力管內（含 50／60Hz）、50／60Hz 分界折線 |
| `shared/src/game/geo/shapes.ts` + `geo.data.json` | 簡化後的縣界多邊形（約 31KB）與解碼、範圍框、重心、點在多邊形內 `prefectureAt` |
| `shared/src/game/geo/project.ts` | 麥卡托投影、視角（`GeoView`）、縮放／平移、沖繩插圖座標轉換 |
| `shared/src/game/geo/tools/build-geo.mjs` | 離線產生 `geo.data.json` 的腳本（手動跑，執行時不連外部） |
| `client/src/ui/geomap/` | `GeoMapView.tsx`（Preact 包裝，動態載入 Pixi）、`geomapScene.ts`（Pixi 場景）、`pixelmap.ts`（像素繪製：地形渲染、像素緩衝、位圖圖示）、`geomapModel.ts`（純模型，有測試）、`types.ts`（props）、`geomap.css`、示範頁 |
| 示範頁 | `client/geomap-demo.html`（開發用，不進正式建置）：`npx vite --config client/vite.config.ts client` 後開 `/geomap-demo.html#logistics|hotel|energy` |

`shared/src/index.ts` 已匯出 `./game/geo`（`GEO_PREFECTURES`、`GEO_REGIONS`、`GEO_POWER_AREAS`、`PrefId`、`makeProjection`、`prefectureAt`…）。名稱特意避開 `entities.ts` 的 `PREFECTURE_NAME`／`KANSAI_PREFECTURES`（id 一致，近畿五縣是 `KINKI_PREFECTURES` 七縣的子集）。

## 資料來源與授權
- **Natural Earth 1:10m「Admin 1 – States, Provinces」**（`ne_10m_admin_1_states_provinces.geojson`，取自 `nvkelso/natural-earth-vector`），下載日 2026-11-29。**公有領域**（naturalearthdata.com Terms of Use：可任意使用、修改、散布，不需出處；仍在此註記）。
- 否決的來源：`dataofjapan/land`——底層是「地球地図日本」，商用要「出處＋向著作權者報告」，不適合直接內建再散布。
- 處理：只取日本 47 縣外環；Douglas-Peucker 容差 0.005°（約 0.5km）、面積小於 0.0012 平方度（約 12 平方公里）的離島省略、座標量化到 0.01° 並 delta 編碼；鹿兒島的與論島（27.2°N 以南）略過以免與沖繩插圖混在一起。結果 6,050 點、31KB。
- 重新產生：`node shared/src/game/geo/tools/build-geo.mjs <ne_10m_admin_1_states_provinces.geojson> shared/src/game/geo/geo.data.json`。原始檔放暫存資料夾，不進專案。
- 沖繩：真實座標，但縣界與圖釘都畫在「插圖」位置（整體平移 `OKINAWA_INSET`＝東經 +7.5°、北緯 +3.5°，九州東南的太平洋，附淡色外框）。**傳給元件的一律是真實經緯度**，元件內部用 `toMapSpace` 轉換；自己用 `makeProjection` 畫東西時要用 `project()`（geomapModel）或先 `toMapSpace`。
- 電力管內：北海道、東北（含新潟）、東京（關東＋山梨＋靜岡）、中部（長野、岐阜、愛知、三重）、北陸、關西、中國、四國、九州、沖繩。50Hz：北海道、東北、東京；60Hz：其餘。縣為最小單位，實際長野、靜岡、新潟的分界在縣內，這裡簡化；`FREQ_BORDER` 是示意折線（`layers.freqLine`）。

## 元件介面
```tsx
import { GeoMapView } from "../ui/geomap/GeoMapView";
<GeoMapView
  groupBy="power"            // "prefecture"(預設) | "region" | "power"：區塊粒度，也是 choropleth／regions 的 key
  choropleth={{ values: { kansai: 0.9, tokyo: 0.2 }, scale: "shortage", domain: [0, 1],
                legend: { title: "電力供需", lo: "過剩", hi: "缺電" }, format: (v) => `${Math.round(v*100)}%` }}
  regions={{ kyushu: { outline: 0xffd166, sub: "+120MW" } }}   // 單一區塊覆蓋：fill / alpha / outline / label / sub / dim
  pins={[{ id: "p1", lon: 135.5, lat: 34.7, icon: "plant", color: "#ffc857", label: "大阪灣火力", sub: "稼動 80%",
           size: 1.3, ring: 0.8, alert: "danger", pulse: eventSeq, priority: 50, dim: false }]}
  links={[{ id: "l1", from: "p1", to: "p2", flow: 0.9, mover: "bolt", state: "ok", both: false, speed: 1.2, dashed: false, label: "FC 90萬kW" }]}
  circles={[{ id: "c1", lon: 139.7, lat: 35.7, radiusKm: 55, color: 0xf2514a, dashed: true, label: "停電風險圈" }]}
  layers={{ freqLine: true }}  // borders / coast / graticule / regionLabels / prefLabels / pins / links / circles / okinawaFrame
  view="japan"                  // "japan" | "kinki" | { prefs: PrefId[] } | { lon, lat, zoom }；值變了才平滑移動，自己拖曳後不會被拉回
  onViewChange={(v) => …}       // 拖曳／縮放結束後回報
  selected={hit}  onPick={(hit) => …}  onHover={(hit) => …}   // GeoHit：pin | link | circle | region | sea
  tooltip={(hit) => string | null}                              // 預設顯示圖釘／區塊名稱
  minute={clock.minute}  weather="rain" weatherIntensity={0.6} // 日夜色調（遊戲分鐘）、天氣粒子（clear/cloud/rain/snow）
  wheelZoom="ctrl"             // 滾輪縮放："ctrl"(預設，按 Ctrl/⌘ 才縮放，否則頁面照常捲動並在地圖上提示) | "always" | "off"
  touchPan="auto"              // 手機單指："auto"(預設，未放大時讓頁面捲動，放大後或雙指才平移縮放) | "always"
  controls={true}  flow={1}                                     // 縮放與「全日本／近畿」按鈕；動畫速度倍率（0＝凍結）
/>
```
- 外層容器要有高度（`.gm-root` 是 100%×100%、min-height 240px）；元件自己用 ResizeObserver。
- 每次 render 都可以丟新陣列：場景只重畫有變的縣填色，圖釘／連線每幀重畫（上限 `GEOMAP_CAPS`：400 圖釘、160 連線、60 圓圈、700 個移動物件、90 個標籤）。
- 圖示 `GeoIcon`：dot、truck、box、bolt、plant、hotel、onsen、warehouse、port、ship、plane、flag、star、house、alert、drill、sun、wind（9×9 像素位圖，`pixelmap.ts` 的 `PIN_ICONS`；新增就加在同一份表：a／l／d＝主色亮暗、k＝深色、w＝白、y＝黃）。連線上的 `mover`：truck／box／ship／plane 會沿線跑並依方向翻面，bolt／dot 是帶拖尾的光點。
- 色階 `scale`：`shortage`（藍＝過剩 → 暗 → 紅＝缺電）、`heat`、`seq`、`occupancy`，或自訂 `[{t, color}]`。`GeoColor` 可用 0xRRGGBB 或 "#rrggbb"。
- `pulse` 的值一改就在該圖釘放一圈脈衝（用事件序號）；`alert` 持續閃爍（warn 黃、danger 紅）；`ring` 是 0–1 進度環（容量、稼動、住房率）。
- **像素風做法**：低解析度「邏輯像素」網格（cell＝2，很大的畫面用 3），整數倍放大、最近鄰。`terrain` 畫布把縣界光柵化後逐像素上色：陸地三階明暗＋Bayer 抖色（雜訊用世界座標，平移不游動）、海岸深色輪廓與淺水帶、縣界細線、會動的像素波紋、深海雜訊、夜色與黃昏暖色；`overlay` 畫布每幀重畫：新幹線鐵道、都市像素大樓（夜裡亮窗）、圓圈（棋盤格抖色）、連線（像素公路／電纜，粗細 1／2／3px 依流量）、移動物件（像素貨車／船／飛機位圖、光點拖尾）、來回航行的船、飄動的雲與雲影、圖釘（影子、深色底板、進度環、警示閃爍、脈衝圈）。文字標籤用 Pixi Text，雨雪是 cell 大小的方塊。
- 效能：地形只在視角、資料、夜色改變時重畫（波紋每秒 2.5 次），疊加層每幀重畫；離開頁面 `destroy`；看不到（IntersectionObserver）時停止 ticker；Pixi 只在掛載時動態 import，並先載入 `pixi.js/unsafe-eval`（CSP 不允許 eval）。

## 三個事業怎麼接
- **物流（分區管理）**：`groupBy="region"`（或自訂縣）＋ choropleth 顯示分區負載；倉庫／轉運站用 `warehouse`／`box`／`port` 圖釘（`ring`＝稼動），幹線用 `mover:"truck"` 的連線（`flow`＝運量、`state` 表示壅塞）；配送圈用 `circles`；點區塊 `onPick` 開分區設定面板。
- **飯店溫泉**：`groupBy="prefecture"`，choropleth 用 `occupancy`（住房率）或溫泉潛力；`hotel`／`onsen`／`drill`（挖掘候補，`dim`＝尚未取得）圖釘；點縣選址、點空地（`kind:"sea"`/region 內座標）用 `GeoHit` 取得縣 id 與經緯度。
- **電力**：`groupBy="power"`，choropleth `scale:"shortage"`，`layers.freqLine`；`plant`／`sun`／`wind` 圖釘、需求點 `bolt`＋`alert`；送電線用 `mover:"bolt"`（`flow`＝送電量、`state:"idle"` 虛線＝未連通）；停電風險用 `circles`；蓋電廠候選地用 `drill`／`plant` 的 `dim` 圖釘。
- 接線時：只傳資料、把 `onPick` 的結果交給事業自己的面板；時間用 `minute`，天氣用 `weather`（可取自商場天氣）。事業頁離開時卸載元件即可。

## 限制與待辦

> 2026-12-03：市區町村層級不做；海外屬超大後期，不排程。
- 縣是最小單位，沒有市區町村；東京都的小笠原、各縣太小的離島已省略。
- 簡化後鄰縣邊界各自簡化，極度放大（> 30×）會看到 0.5km 等級的縫隙。
- 海外（超大後期）尚未支援：之後可加第二組底圖資料，`GeoView`／投影不變。
- 標籤避讓是貪婪法；圖釘很密時靠 `priority`／`labelAlways` 控制。
- 像素化是邊緣光柵化後門檻化，細於 1 邏輯像素的半島與小島會被吃掉，放大即可看到。
- 沒有自動化的 Pixi 畫面測試（單元測試只涵蓋純模型與資料）；畫面靠示範頁人工驗收，截圖放在協作筆記資料夾 `geomap-shots/`（`pixel-*.jpg` 是像素版；舊的向量版截圖已過時）。
