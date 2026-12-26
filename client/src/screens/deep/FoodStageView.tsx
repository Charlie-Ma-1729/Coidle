// 外食・食品動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { FoodStage } from "./FoodStage";
import type { StageInput } from "./FoodStage.sim";
import { CameraBar } from "../../ui/camera";
import { foodCams } from "./cameras";

export function FoodStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<FoodStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./FoodStage").then(async ({ FoodStage }) => {
      if (dead || !host.current) return;
      const st = await FoodStage.create(host.current);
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
      <CameraBar stage={stage} cams={foodCams(input)} />
      <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="食品工廠、通路與外食分店的街景" />
    </>
  );
}
