// 藝人經紀事務所（talent）的專屬畫面入口。名冊 JSON 很大（約 275KB），所以真正的面板（TalentPanel）動態載入，
// 不拖慢主程式；載入前先顯示一張占位卡。規則見 shared/src/game/deep/talentRules.ts；設計見 docs/venture-talent.md。
import { useEffect, useState } from "preact/hooks";
import type { ComponentType } from "preact";
import { Card } from "../../components/ui";
import type { DeepSceneProps } from "./index";

export function TalentScene(props: DeepSceneProps) {
  const [Panel, setPanel] = useState<ComponentType<DeepSceneProps> | null>(null);
  useEffect(() => {
    let dead = false;
    void import("./TalentPanel").then((m) => {
      if (!dead) setPanel(() => m.TalentPanel);
    });
    return () => {
      dead = true;
    };
  }, []);
  if (!Panel)
    return (
      <Card title="🎤 事務所實景">
        <p class="small dim">舞台搭設中…</p>
      </Card>
    );
  return <Panel {...props} />;
}
