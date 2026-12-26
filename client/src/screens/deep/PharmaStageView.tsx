// 藥妝・醫療動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { PharmaStage } from "./PharmaStage";
import type { StageInput } from "./PharmaStage.sim";
import { CameraBar } from "../../ui/camera";
import { pharmaCams } from "./cameras";

export function PharmaStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<PharmaStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./PharmaStage").then(async ({ PharmaStage }) => {
      if (dead || !host.current) return;
      const st = await PharmaStage.create(host.current);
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
      <CameraBar stage={stage} cams={pharmaCams(input)} />
      <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="藥妝與診所的街景" />
    </>
  );
}
