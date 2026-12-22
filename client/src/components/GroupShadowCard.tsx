import { HQ_LEGAL, POLITICS, TENDER_PEEK_HINT, UNDERCURRENT, dayOfTick, type PublicMallState } from "@coidle/shared";
import { money } from "../format";
import { run } from "../store";
import { Btn, Card, Chip } from "./ui";

/** 集團層的暗潮：政界、法務本部、醜聞 */
export function GroupShadowCard({ s }: { s: PublicMallState }) {
  if (!UNDERCURRENT.enabled || !s.group) return null;
  const day = dayOfTick(s.tick);
  const pol = s.politics && s.politics.until > day ? s.politics.level : 0;
  const scandal = (s.scandal ?? 0) - day;
  return (
    <Card title="🌘 檯面下">
      {scandal > 0 && <Chip tone="amber">醜聞發酵中，股權估值下跌（剩 {scandal} 天）</Chip>}
      <p class="small">政界：獻金與人脈讓投標信用加分，效期到下次投票日。扶植人脈有被起底的風險。</p>
      <div class="seg">
        {POLITICS.map((p, i) => (
          <Btn key={p.name} small kind={pol === i ? "primary" : undefined} onClick={() => run({ type: "setPolitics", level: i })}>
            {p.name}
            {p.cost > 0 && ` ${money(p.cost)}`}
          </Btn>
        ))}
      </div>
      <p class="small">集團法務本部：本部與事業出事時罰款較少、醜聞較快退燒。</p>
      <div class="seg">
        {HQ_LEGAL.map((l, i) => (
          <Btn key={l.name} small kind={(s.hqLegal ?? 0) === i ? "primary" : undefined} onClick={() => run({ type: "setHqLegal", level: i })}>
            {l.name}
            {l.wage > 0 && ` ${money(l.wage)}/日`}
          </Btn>
        ))}
      </div>
      <p class="small dim">{TENDER_PEEK_HINT}</p>
    </Card>
  );
}
