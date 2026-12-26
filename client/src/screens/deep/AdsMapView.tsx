import { useEffect, useRef, useState } from "preact/hooks";
import type { AdsHud, AdsMapData, AdsMapScene } from "./AdsMapScene";
import type { SlotView } from "./AdsMap";
import { CameraBar } from "../../ui/camera";
import { thirds } from "./cameras";
import { MAP_H, MAP_W } from "./AdsMap";

const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
const WX: Record<string, string> = { clear: "晴", cloudy: "陰", rain: "雨", storm: "颱風" };

/** 廣告事業的動態街景：進到事業頁才載入 Pixi。時鐘與人流用 DOM 小標籤疊在畫面外，不壓在畫面物件上。 */
export function AdsMapView(props: { data: AdsMapData; onSelect: (v: SlotView | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<AdsMapScene | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [hud, setHud] = useState<AdsHud | null>(null);

  useEffect(() => {
    let dead = false;
    void import("./AdsMapScene").then(async ({ AdsMapScene }) => {
      if (dead || !host.current) return;
      const sc = await AdsMapScene.create(host.current);
      if (dead) return sc.destroy();
      scene.current = sc;
      sc.setSelectHandler((v) => latest.current.onSelect(v));
      sc.setHudHandler(setHud);
      sc.setData(latest.current.data);
    });
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setData(props.data);
  }, [props.data]);

  return (
    <div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;font-size:.85rem">
        <span class="chip chip-cyan">{hud ? hhmm(hud.minute) : "--:--"}</span>
        <span class="chip chip-dim">{hud?.slot ?? "—"}</span>
        <span class="chip chip-dim">{WX[props.data.weather] ?? props.data.weather}</span>
        <span class="chip chip-amber">人流 {hud ? Math.round(hud.heat * 100) : "—"}%</span>
      </div>
      <CameraBar stage={scene} cams={thirds(MAP_W, MAP_H, ["左街", "中街", "右街"])} />
      <div ref={host} class="ads-map" aria-label="廣告看板網街景" style="position:relative;width:100%;aspect-ratio:320/200;background:#0a0e1d;border-radius:6px;overflow:hidden" />
    </div>
  );
}
