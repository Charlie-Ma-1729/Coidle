// 競馬事業場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { KeibaStage } from "./KeibaStage";
import { keibaCams, type KeibaStageInput } from "./KeibaStage.sim";
import { CameraBar } from "../../ui/camera";
import type { LiveFrame } from "../keiba/venueRace";

export function KeibaStageView({ input, live }: { input: KeibaStageInput; live: () => LiveFrame | null }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<KeibaStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./KeibaStage").then(async ({ KeibaStage }) => {
      if (dead || !host.current) return;
      const st = await KeibaStage.create(host.current);
      if (dead) return st.destroy();
      stage.current = st;
      st.setLive(live);
      st.setInput(latest.current);
    });
    return () => {
      dead = true;
      stage.current?.destroy();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    stage.current?.setInput(input);
  }, [input]);

  return (
    <>
      <CameraBar stage={stage} cams={keibaCams(input)} />
      <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="競馬場的看台、跑道、廄舍與牧場" />
    </>
  );
}
