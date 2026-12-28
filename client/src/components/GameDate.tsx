import { fullTimeText, useLiveExtra } from "../serverTime";
import type { PublicMallState } from "@coidle/shared";

/** 集團與事業畫面的目前遊戲日期時間（逐分鐘走） */
export function GameDate({ s }: { s: PublicMallState }) {
  const extra = useLiveExtra(s);
  return (
    <span class="game-date" data-testid="game-date">
      🕒 {fullTimeText(s.tick, extra)}
    </span>
  );
}
