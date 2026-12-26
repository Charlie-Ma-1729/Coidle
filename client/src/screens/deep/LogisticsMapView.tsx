import { useEffect, useRef } from "preact/hooks";
import type { LogisticsStage } from "./LogisticsStage";
import type { StageInput } from "./LogisticsStage.sim";
import { CameraBar } from "../../ui/camera";
import { logisticsCams } from "./cameras";
import { STAGE_H, STAGE_W } from "./LogisticsStage.geo";

/** 調度室畫面：打開事業頁才載入 Pixi；離開頁面就銷毀（停止動畫）。動畫只是示意，帳目以伺服器為準。 */
export function LogisticsMapView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LogisticsStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./LogisticsStage").then(async ({ LogisticsStage }) => {
      if (dead || !host.current) return;
      const sc = await LogisticsStage.create(host.current);
      if (dead) return sc.destroy();
      scene.current = sc;
      sc.setInput(latest.current);
    });
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setInput(input);
  }, [input]);

  return (
    <>
      <CameraBar stage={scene} cams={logisticsCams(STAGE_W, STAGE_H)} />
      <div class="st-facmap" ref={host} aria-label="物流調度室" style="width:100%;aspect-ratio:16/9;min-height:220px" />
    </>
  );
}
