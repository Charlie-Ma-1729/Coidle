import { useEffect, useRef } from "preact/hooks";
import type { AdsMapData } from "./AdsMapScene";
import type { AdsMapScene } from "./AdsMapScene";
import type { SlotView } from "./AdsMap";

/** 廣告事業的動態街景：進到事業頁才載入 Pixi。動畫只是示意，帳目以伺服器為準。 */
export function AdsMapView(props: { data: AdsMapData; onSelect: (v: SlotView | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<AdsMapScene | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let dead = false;
    void import("./AdsMapScene").then(async ({ AdsMapScene }) => {
      if (dead || !host.current) return;
      const sc = await AdsMapScene.create(host.current);
      if (dead) return sc.destroy();
      scene.current = sc;
      sc.setSelectHandler((v) => latest.current.onSelect(v));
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

  return <div ref={host} class="ads-map" aria-label="廣告看板網街景" style="position:relative;width:100%;aspect-ratio:640/400;background:#0a0e1d;border-radius:6px;overflow:hidden" />;
}
