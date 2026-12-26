// 金融業動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景。
import { useEffect, useRef } from "preact/hooks";
import type { FinanceStage } from "./FinanceStage";
import type { StageInput } from "./FinanceStage.sim";
import { CameraBar } from "../../ui/camera";
import { financeCams } from "./cameras";

export function FinanceStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<FinanceStage | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./FinanceStage").then(async ({ FinanceStage }) => {
      if (dead || !host.current) return;
      const st = await FinanceStage.create(host.current);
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
      <CameraBar stage={stage} cams={financeCams(input)} />
      <div class="st-facmap" ref={host} style="aspect-ratio:360/170;max-height:420px;min-height:200px;width:100%" aria-label="銀行總行、金庫與分行的街景" />
    </>
  );
}
