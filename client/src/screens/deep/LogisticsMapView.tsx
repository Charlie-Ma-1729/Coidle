import { useEffect, useRef } from "preact/hooks";
import type { LogisticsStage } from "./LogisticsStage";
import type { StageSnap } from "./LogisticsStage.sim";

/** 調度室畫面：打開事業頁才載入 Pixi。動畫只是示意，帳目以伺服器為準。 */
export function LogisticsMapView(props: { snap: StageSnap; day: number }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LogisticsStage | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let dead = false;
    void import("./LogisticsStage").then(async ({ LogisticsStage }) => {
      if (dead || !host.current) return;
      const sc = await LogisticsStage.create(host.current);
      if (dead) return sc.destroy();
      scene.current = sc;
      sc.setSnap(latest.current.snap, latest.current.day);
    });
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  const key = JSON.stringify(props.snap) + props.day;
  useEffect(() => {
    scene.current?.setSnap(props.snap, props.day);
  }, [key]);

  return <div class="st-facmap" ref={host} aria-label="物流調度室示意圖" style="width:100%;aspect-ratio:8/5;min-height:200px" />;
}
