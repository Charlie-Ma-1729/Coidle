// 飯店「選址與源泉開發」地圖：用共用日本地圖（GeoMapView，groupBy=prefecture）。
// 溫泉地＝onsen 圖釘、自家旅館＝hotel、候補挖掘點＝drill（dim＝尚未取得）。點縣或溫泉地看資訊卡，在卡片上探勘、申請許可、掘削。
// 規則說明：docs/venture-hotel.md「選址與源泉開發」。
import { useState } from "preact/hooks";
import { worldEntity } from "@coidle/shared";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoHit, GeoPin } from "../../ui/geomap/types";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { SEGMENTS, SITES, SITE_IDS, TUNE, siteDist, siteIsHome, type HotelDeep, type SiteId } from "../../../../shared/src/game/deep/hotelData";
import {
  DRILL_DAYS,
  PERMIT_COST,
  PERMIT_DAYS,
  PROSPECTS_PER_SITE,
  SITE_ENTRY_COST,
  SITE_GEO,
  SITE_RIVALS,
  SURVEY_DAYS,
  drillChance,
  drillCost,
  geologyOf,
  permitChance,
  prospectKey,
  surveyCost,
  surveyView,
  wellIncome,
  type ProspectStage,
} from "../../../../shared/src/game/deep/hotelGeo";
import { SPRINGS, SITE_SPRINGS } from "../../../../shared/src/game/deep/hotelSpa";

type Act = (action: string, args: Record<string, unknown>, ok?: string) => unknown;
type Mode = "potential" | "occupancy";

const STAGE_TEXT: Record<ProspectStage | "none", string> = {
  none: "尚未取得",
  surveying: "探勘中",
  surveyed: "已探勘",
  permitting: "許可審議中",
  permitted: "許可核准",
  drilling: "掘削中",
  done: "已湧出",
  failed: "掘削失敗",
  denied: "許可被駁回",
};
const STAGE_COLOR: Record<ProspectStage | "none", number> = {
  none: 0x8a93aa,
  surveying: 0xffd166,
  surveyed: 0x59d6d6,
  permitting: 0xf0a030,
  permitted: 0x59d68a,
  drilling: 0xf2514a,
  done: 0x2ec4b6,
  failed: 0x9aa3b8,
  denied: 0x9aa3b8,
};
const MONTH_NAMES = ["", "1 月", "2 月", "3 月", "4 月", "5 月", "6 月", "7 月", "8 月", "9 月", "10 月", "11 月", "12 月"];
const SEG_NAME: Record<string, string> = Object.fromEntries(Object.values(SEGMENTS).map((s) => [s.id, s.name]));

/** 溫泉潛力（0–1）：地區需求規模與湧出條件 */
export const potentialOf = (site: SiteId): number => {
  const d = SITES[site];
  const g = [0, 1, 2].map((i) => geologyOf(site, i));
  const rich = g.reduce((a, x) => a + x.flow, 0) / g.length / 260;
  return Math.max(0.1, Math.min(1, 0.25 + (d.vol - 0.95) * 1.2 + rich * 0.45));
};

export function HotelMap({ h, act, day }: { h: HotelDeep; act: Act; day: number; minute?: number }) {
  const [sel, setSel] = useState<SiteId>(h.site);
  const [mode, setMode] = useState<Mode>("potential");
  const [view, setView] = useState<"japan" | "kinki">("japan");
  const pref = (site: SiteId): string => SITE_GEO[site].pref;
  const values: Record<string, number> = {};
  for (const id of SITE_IDS) {
    const p = pref(id);
    if (mode === "potential") values[p] = Math.max(values[p] ?? 0, potentialOf(id));
  }
  if (mode === "occupancy") values[pref(h.site)] = h.today?.occ ?? 0;

  const pins: GeoPin[] = [];
  for (const id of SITE_IDS) {
    const d = SITES[id];
    const g = SITE_GEO[id];
    pins.push({ id: `onsen:${id}`, lon: g.lon, lat: g.lat, icon: "onsen", color: siteIsHome(id, h.home) ? 0xffc857 : 0x6fa8dc, label: d.name, sub: siteIsHome(id, h.home) ? "起步區" : `距離 ${siteDist(id, h.home)}`, size: id === sel ? 1.5 : 1.1, priority: siteIsHome(id, h.home) ? 40 : 20, labelAlways: id === sel || siteIsHome(id, h.home) });
  }
  const own = SITE_GEO[h.site];
  pins.push({ id: "hotel", lon: own.lon + 0.12, lat: own.lat - 0.1, icon: "hotel", color: 0xff7aa8, label: "自家旅館", sub: h.today ? `住房率 ${Math.round(h.today.occ * 100)}%` : undefined, size: 1.4, ring: h.today?.occ ?? 0, priority: 60, labelAlways: true });
  const shown = new Set<SiteId>([sel, h.site]);
  for (const k of Object.keys(h.prospects ?? {})) shown.add(k.split(":")[0] as SiteId);
  for (const site of shown) {
    for (let i = 0; i < PROSPECTS_PER_SITE; i++) {
      const st = h.prospects?.[prospectKey(site, i)]?.stage ?? "none";
      const geo = geologyOf(site, i);
      pins.push({ id: `drill:${site}:${i}`, lon: geo.lon, lat: geo.lat, icon: "drill", color: STAGE_COLOR[st], dim: st === "none", alert: st === "failed" || st === "denied" ? "danger" : undefined, label: st === "none" ? undefined : `候補 ${i + 1}`, sub: st === "none" ? undefined : STAGE_TEXT[st], size: 0.9 });
    }
  }
  for (const [i, w] of (h.wells ?? []).entries()) {
    const near = geologyOf(w.site, i);
    pins.push({ id: `well:${i}`, lon: near.lon + 0.05, lat: near.lat + 0.05, icon: "star", color: 0xffd166, label: "外售源泉", sub: `${money(wellIncome(w))}/日`, size: 1 });
  }

  const pick = (hit: GeoHit): void => {
    if (hit.kind === "pin") {
      const m = /^onsen:(.+)$/.exec(hit.id) ?? /^drill:([a-z]+):\d+$/.exec(hit.id);
      if (m?.[1] && m[1] in SITES) setSel(m[1] as SiteId);
    } else if (hit.kind === "region") {
      const site = SITE_IDS.find((id) => pref(id) === hit.id);
      if (site) setSel(site);
    }
  };

  const site = SITES[sel];
  const geoSel = SITE_GEO[sel];
  const opened = h.stat.nights > 0;
  const neighbors = (h.site === sel ? h.springs?.length ?? 0 : 0) + (h.wells ?? []).filter((w) => w.site === sel).length;
  const compliance = h.lic?.compliance ?? 90;
  const mix = Object.entries(SEGMENTS).map(([id]) => [id, site.mix[id as keyof typeof site.mix] ?? 8] as const).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const months = Object.entries(site.bias).filter(([, v]) => (v ?? 1) >= 1.1).map(([m]) => MONTH_NAMES[Number(m)]).join("、");
  const lowMonths = Object.entries(site.bias).filter(([, v]) => (v ?? 1) <= 0.85).map(([m]) => MONTH_NAMES[Number(m)]).join("、");
  const rivals = SITE_RIVALS[sel].map((id) => worldEntity(id)?.name ?? id);
  const fixedMult = 1 + TUNE.DIST_COST * siteDist(sel, h.home);

  return (
    <>
      <Card title="🗾 選址與源泉開發" right={<Chip>{SITES[h.site].name}（{SITES[h.site].pref}）</Chip>}>
        <div class="stack">
          <div class="row">
            <Btn small kind={mode === "potential" ? "primary" : "ghost"} onClick={() => setMode("potential")}>色塊：溫泉潛力</Btn>
            <Btn small kind={mode === "occupancy" ? "primary" : "ghost"} onClick={() => setMode("occupancy")}>色塊：自家住房率</Btn>
            <Btn small kind={view === "japan" ? "primary" : "ghost"} onClick={() => setView("japan")}>全日本</Btn>
            <Btn small kind={view === "kinki" ? "primary" : "ghost"} onClick={() => setView("kinki")}>近畿特寫</Btn>
          </div>
          <div style="height:min(62vh,520px);min-height:300px;position:relative">
            <GeoMapView
              groupBy="prefecture"
              choropleth={{ values, scale: mode === "occupancy" ? "occupancy" : "heat", domain: [0, 1], legend: { title: mode === "occupancy" ? "住房率" : "溫泉潛力", lo: "低", hi: "高" }, format: (v) => `${Math.round(v * 100)}%` }}
              pins={pins}
              view={view}
              selected={{ kind: "pin", id: `onsen:${sel}` }}
              onPick={pick}
              minute={12 * 60}
              weather="clear"
              ariaLabel="日本地圖：溫泉地、自家旅館與源泉候補點"
            />
          </div>
          <p class="small dim">金色＝近畿起步區的溫泉地、藍色＝遠方；粉紅是自家旅館；鑽探圖示是候補挖掘點（灰＝尚未取得）。點圖釘或縣看資訊。</p>
        </div>
      </Card>

      <Card title={`♨️ ${site.name}（${site.pref}）`} right={<Chip tone={siteIsHome(sel, h.home) ? "amber" : "cyan"}>{siteIsHome(sel, h.home) ? "起步區" : `距離 ${siteDist(sel, h.home)}`}</Chip>}>
        <div class="stack">
          <p class="small dim">{site.blurb}</p>
          <div class="kv-grid">
            <div><small class="dim">可能的泉質</small><b>{SITE_SPRINGS[sel].map((k) => SPRINGS[k].name.split("（")[0]).join("、")}</b></div>
            <div><small class="dim">主要客層</small><b>{mix.map(([id]) => SEG_NAME[id]).join("、")}</b></div>
            <div><small class="dim">旺季</small><b>{months || "—"}</b></div>
            <div><small class="dim">淡季</small><b>{lowMonths || "—"}</b></div>
            <div><small class="dim">客房上限</small><b>{site.roomMax} 間</b></div>
            <div><small class="dim">日固定成本加成</small><b>×{fixedMult.toFixed(2)}</b></div>
            <div><small class="dim">開辦／換地進入成本</small><b>{money(SITE_ENTRY_COST(sel, h.home))}</b></div>
            <div><small class="dim">入札資格（該府縣）</small><b>D 級起算</b></div>
          </div>
          <p class="small dim">同地區競爭旅館：{rivals.join("、")}。</p>
          {sel !== h.site && !opened && (
            <Btn small kind="primary" onClick={() => act("chooseSite", { site: sel }, "已換溫泉地")}>
              把這間旅館設在{site.name}（進入成本 {money(SITE_ENTRY_COST(sel, h.home))}）
            </Btn>
          )}
          {sel !== h.site && opened && <p class="small dim">這間旅館已經在{SITES[h.site].name}營業。要在{site.name}開新旅館，請到集團首頁開辦第 2 間，並在開張前用這張地圖選址。</p>}
        </div>
      </Card>

      <Card title="⛏️ 源泉開發候補點" right={<Chip>既有源泉 {neighbors} 口</Chip>}>
        <div class="stack">
          <p class="small dim">流程：探勘（{SURVEY_DAYS} 天，揭露泉質與近似溫度／湧出量，成功率 +25 點）→ 申請許可（{PERMIT_DAYS} 天，府縣溫泉審議會，核准率約 {Math.round(permitChance(neighbors, compliance) * 100)}%）→ 掘削（{DRILL_DAYS} 天）。自家只能用同溫泉地的源泉；別處的只能外售。</p>
          {Array.from({ length: PROSPECTS_PER_SITE }, (_, i) => {
            const key = prospectKey(sel, i);
            const p = h.prospects?.[key];
            const st = p?.stage ?? "none";
            const view = p?.surveyed || st === "done" ? surveyView(sel, i) : null;
            const canOwn = sel === h.site;
            return (
              <div key={key} class="stack" style="border:1px solid rgba(255,255,255,.1);border-radius:6px;padding:8px">
                <div class="row">
                  <b>候補點 {i + 1}</b>
                  <Chip tone={st === "done" ? "green" : st === "failed" || st === "denied" ? "red" : st === "none" ? "dim" : "amber"}>{STAGE_TEXT[st]}</Chip>
                  {p?.until !== undefined && p.until > day && <span class="small dim">（第 {p.until} 天完成）</span>}
                </div>
                <p class="small dim">
                  {view
                    ? `泉質 ${SPRINGS[view.kind].name.split("（")[0]}・溫度約 ${view.temp[0]}–${view.temp[1]}°C・湧出量約 ${view.flow[0]}–${view.flow[1]} L/分・深度約 ${view.depth} m`
                    : "地質未知（探勘後才看得到泉質與估計的溫度、湧出量）"}
                  {st === "done" && p?.result ? `　→ 實際 ${p.result.flow} L/分、${p.result.temp}°C（${p.use === "sell" ? "外售" : "自家"}）` : ""}
                </p>
                <div class="row">
                  {(st === "none" || st === "failed") && <Btn small onClick={() => act("survey", { key }, "開始探勘")}>探勘 {money(surveyCost(sel, h.home))}</Btn>}
                  {(st === "none" || st === "surveyed" || st === "failed" || (st === "denied" && (p?.retryAt ?? 0) <= day)) && <Btn small onClick={() => act("applyPermit", { key }, "已送出許可申請")}>申請許可 {money(PERMIT_COST)}</Btn>}
                  {st === "denied" && (p?.retryAt ?? 0) > day && <span class="small dim">第 {p!.retryAt} 天後可再申請</span>}
                  {st === "permitted" && (
                    <>
                      {canOwn && <Btn small kind="primary" onClick={() => act("drillAt", { key, use: "own" }, "開始掘削（自家）")}>掘削・自家 {money(drillCost(sel, i))}（成功率約 {Math.round(drillChance(sel, !!p?.surveyed, neighbors) * 100)}%）</Btn>}
                      <Btn small onClick={() => act("drillAt", { key, use: "sell" }, "開始掘削（外售）")}>掘削・外售 {money(drillCost(sel, i))}</Btn>
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {(h.wells?.length ?? 0) > 0 && (
            <p class="small">外售中的源泉：{(h.wells ?? []).map((w) => `${SITES[w.site].name}・${SPRINGS[w.kind].name.split("（")[0]} ${w.flow} L/分（${money(wellIncome(w))}/日）`).join("、")}。</p>
          )}
          <p class="small dim">低於 42°C 的源泉要加溫（成本增加）；低於 38°C 又掛「かけ流し」招牌就算標示不實。</p>
        </div>
      </Card>
    </>
  );
}
