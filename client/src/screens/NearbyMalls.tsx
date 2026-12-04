// 附近的對手（2026-12 重新設計）：依「實際距離」取最近的幾座真實商場（真人與世界商場一視同仁，不標類型），
// 不看縣界，所以沒有同站、同縣也找得到。每座標出距離、站型、客群重疊與搶客效力，按鈕直接去名錄出手。
import { useEffect, useState } from "preact/hooks";
import { GEO_PREF_BY_ID, NEARBY_EVENT, PERSONA_BY_ID, PROMO_BY_ID, nearbyEventPersonas, SITE_DIST, STATION_TIER_NAME, STATION_TYPE_NAME, mixOverlap, nearestMalls, siteDistance, siteMix, stationById, type DirectoryEntry, type PersonaId } from "@coidle/shared";
import { api, type WorldView } from "../api";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { mallId, sitePickerOpen, state, worldFocus, worldTabRequest } from "../store";
import { money } from "../format";

export const NEARBY_COUNT = 5;

const kmText = (km: number): string => (km === 0 ? "同一站" : km < 10 ? `約 ${km.toFixed(1)} km` : `約 ${Math.round(km)} km`);
const overlapText = (o: number): { text: string; tone: "red" | "amber" | "dim" } => (o >= 0.93 ? { text: "搶同一批客人", tone: "red" } : o >= 0.8 ? { text: "客群部分重疊", tone: "amber" } : { text: "客群不太重疊", tone: "dim" });

export function NearbyMalls() {
  const s = state.value;
  const id = mallId.value;
  const [view, setView] = useState<WorldView | null>(null);
  const [related, setRelated] = useState<string[]>([]);
  useEffect(() => {
    api.world().then(setView, () => setView(null));
    if (id !== null) api.alliances(id).then((r) => setRelated(r.related ?? []), () => setRelated([]));
  }, [id]);
  const myStation = s?.site?.station;
  const mine = stationById(myStation);
  const hits = view && mine ? nearestMalls(id !== null ? `m:${id}` : undefined, myStation, view.entries, NEARBY_COUNT) : [];
  const go = (e: DirectoryEntry) => {
    worldFocus.value = { key: e.key };
    worldTabRequest.value = "dir";
  };
  return (
    <Card title="🏙 附近的對手" right={<span class="small dim">依實際距離取最近 {NEARBY_COUNT} 間</span>}>
      {!mine ? (
        <div class="stack">
          <p class="small dim">要先選好商場所在的車站，才知道誰離你最近。</p>
          <div>
            <Btn small kind="primary" onClick={() => (sitePickerOpen.value = true)}>
              選擇車站
            </Btn>
          </div>
        </div>
      ) : !view ? (
        <Empty>讀取中…</Empty>
      ) : hits.length === 0 ? (
        <Empty>附近還沒有其他商場。</Empty>
      ) : (
        <div class="stack" data-testid="nearby-malls">
          <p class="small dim">
            你在 {mine.name} 站（{STATION_TYPE_NAME[mine.type]}站）。越近的商場，搶客與聯名的效果越強（同站 ×{SITE_DIST.compete.same}、同都市圈 ×{SITE_DIST.compete.metro}、同地區 ×{SITE_DIST.compete.zone}、更遠 ×{SITE_DIST.compete.far}）。
          </p>
          {hits.map(({ entry: e, km }) => {
            const st = stationById(e.station);
            const near = st ? siteDistance(mine, st) : "far";
            const ov = st ? overlapText(mixOverlap(siteMix(mine), siteMix(st))) : null;
            const ev = view.events?.[e.key];
            const evDef = ev && ev.until > Date.now() ? PROMO_BY_ID[ev.kind] : undefined;
            const evHours = ev ? Math.max(1, Math.ceil((ev.until - Date.now()) / 3_600_000)) : 0;
            // 主打的客群：全部都吸就寫「各類客人」，否則列出拉力最強的兩種
            const pull = evDef ? nearbyEventPersonas(evDef.id) : [];
            const lift = (x: PersonaId) => evDef?.traffic[x] ?? evDef?.traffic.all ?? 1;
            const evTargets = pull.length === 6 && !evDef?.traffic.tourist ? "各類客人" : [...pull].sort((a, b) => lift(b) - lift(a)).slice(0, 2).map((x) => PERSONA_BY_ID[x].name).join("、");
            const shielded = (view.shields[e.key] ?? 0) > Date.now();
            const mix = st ? siteMix(st) : null;
            const affiliate = related.includes(e.key);
            const strong = mix ? (Object.keys(mix) as PersonaId[]).sort((a, b) => mix[b] - mix[a]).slice(0, 2) : [];
            return (
              <div class="rival" key={e.key} data-testid="nearby-row">
                <div class="row between" style={{ gap: "8px" }}>
                  <div>
                    <b>{e.name}</b> <Chip tone={km === 0 ? "red" : km < 30 ? "amber" : "dim"}>{kmText(km)}</Chip> {shielded && <Chip tone="dim">🛡 保護中</Chip>}{" "}
                    {evDef && (
                      <Chip tone="red">
                        {evDef.icon} {evDef.name}・吸{evTargets}・還有 {evHours} 小時
                      </Chip>
                    )}
                    <div class="small dim">
                      {st ? `${st.name}站・${GEO_PREF_BY_ID[st.pref].short}・${STATION_TIER_NAME[st.tier]}站／${STATION_TYPE_NAME[st.type]}` : ""}
                      {e.group ? `・${e.group}` : ""}
                    </div>
                  </div>
                  <Btn small onClick={() => go(e)}>
                    {affiliate ? "看名錄" : "商戰・聯名"}
                  </Btn>
                </div>
                <div class="row small" style={{ gap: "6px", flexWrap: "wrap" }}>
                  <span>
                    Lv.{e.level}・分數 {e.score.toFixed(0)}・主打 {e.topCategory}・近 30 日營收 {money(e.revenue30)}
                  </span>
                </div>
                <div class="row small" style={{ gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                  {affiliate ? <Chip tone="green">🔗 關係企業・互相導流合作</Chip> : ov && <Chip tone={ov.tone}>{ov.text}</Chip>}
                  <span class="dim">客人偏 {strong.map((p) => PERSONA_BY_ID[p].name).join("、")}</span>
                  {!affiliate && <span class="dim">搶客效力 ×{SITE_DIST.compete[near]}</span>}
                </div>
              </div>
            );
          })}
          <p class="small dim">附近的商場辦行銷活動時（標示在名稱旁），會照活動的內容吸走你一小部分客人（吸引哪些客群、拉力多強、辦多久都跟著那個活動），最多約 {Math.round(NEARBY_EVENT.maxCut * 100)}%、暫時的；越近影響越大，太遠不受影響。</p>
          <p class="small dim">想看全部商場、或對某一間出手，點「商戰・聯名」會帶你到名錄並展開它。</p>
        </div>
      )}
    </Card>
  );
}
