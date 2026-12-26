import { useEffect, useRef } from "preact/hooks";
import type { EnergyMapScene, MapInput } from "./EnergyMapScene";
import { CameraBar } from "../../ui/camera";
import { thirds } from "./cameras";
import { MAP_H, MAP_W } from "./EnergyMapModel";

/** 電力事業的動態場景：進到事業頁才載入 Pixi。動畫只是示意，帳目以伺服器日報為準。 */
export function EnergyMapView(props: MapInput) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<EnergyMapScene | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let dead = false;
    void import("./EnergyMapScene")
      .then(async ({ EnergyMapScene }) => {
        if (dead || !host.current) return;
        const sc = await EnergyMapScene.create(host.current);
        if (dead) return sc.destroy();
        scene.current = sc;
        sc.setInput(latest.current);
      })
      .catch(() => {
        // 沒有畫布（無 WebGL／測試環境）：只是少了動畫，其他面板照常
      });
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setInput(props);
  });

  return (
    <>
      <CameraBar stage={scene} cams={thirds(MAP_W, MAP_H, ["發電場", "中段", "送電端"])} />
      <div class="en-map" ref={host} aria-label="發電場動態示意圖" style="position:relative;width:100%;aspect-ratio:16/9;background:#070b1f;border-radius:6px;overflow:hidden" />
    </>
  );
}
