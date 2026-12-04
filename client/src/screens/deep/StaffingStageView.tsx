// 人力派遣・教育動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { StaffingStage, StaffingStageInput } from "./StaffingStage";

export function StaffingStageView({ input }: { input: StaffingStageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<StaffingStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./StaffingStage")
      .then(async ({ StaffingStage }) => {
        if (dead || !host.current) return;
        const st = await StaffingStage.create(host.current);
        if (dead) return st.destroy();
        stage.current = st;
        st.setInput(latest.current);
      })
      .catch(() => {});
    return () => {
      dead = true;
      stage.current?.destroy();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    stage.current?.setInput(input);
  }, [input]);

  return <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="補習班大樓與派遣事務所" />;
}
