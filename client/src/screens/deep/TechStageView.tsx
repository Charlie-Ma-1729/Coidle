// 科技・電商支付動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { TechStage } from "./TechStage";
import type { StageInput } from "./TechStage.sim";
import { CameraBar } from "../../ui/camera";
import { techCams } from "./cameras";

export function TechStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<TechStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./TechStage").then(async ({ TechStage }) => {
      if (dead || !host.current) return;
      const st = await TechStage.create(host.current);
      if (dead) return st.destroy();
      stage.current = st;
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
      <CameraBar stage={stage} cams={techCams(input)} />
      <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="物流中心、取貨櫃站與支付營運中心的街景" />
    </>
  );
}
