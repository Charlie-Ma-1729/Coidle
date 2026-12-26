// 藝人經紀動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { TalentStage } from "./TalentStage";
import { W, sceneHeight, type StageInput } from "./TalentStage.sim";
import { CameraBar } from "../../ui/camera";
import { talentCams } from "./cameras";

export function TalentStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<TalentStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./TalentStage").then(async ({ TalentStage }) => {
      if (dead || !host.current) return;
      const st = await TalentStage.create(host.current);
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
      <CameraBar stage={stage} cams={talentCams()} />
      <div class="st-facmap" ref={host} style={`aspect-ratio:${W}/${sceneHeight(input.entry, input.posters?.length)};max-height:${420 + (input.entry?.length ? 100 : 0) + (input.posters?.length ? 140 : 0)}px;min-height:200px;width:100%`} aria-label="藝人經紀事務所場景" />
    </>
  );
}
