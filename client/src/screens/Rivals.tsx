import { PERSONA_BY_ID, PERSONA_IDS, coopMult, playerAppeal, playerScore, type PersonaId, type PublicMallState } from "@coidle/shared";
import { Card, Chip } from "../components/ui";
import { PERSONA_ICONS } from "../icons";
import { state } from "../store";
import { NearbyMalls } from "./NearbyMalls";

// 商戰：看自己商場對各客群的吸引力，以及附近的商場（活動會影響你）。2026-12 已移除固定的連鎖對手。

function Appeal({ s }: { s: PublicMallState }) {
  const coop = coopMult(s);
  return (
    <Card title="📊 各客群的吸引力" right={<span class="small dim">綜合 {playerScore(s).toFixed(1)}</span>}>
      <div class="stack">
        {PERSONA_IDS.map((p: PersonaId) => (
          <div class="row between small" key={p}>
            <span>
              {PERSONA_ICONS[p]} {PERSONA_BY_ID[p].name}
            </span>
            <span class="dim">{playerAppeal(s, p).toFixed(0)}</span>
          </div>
        ))}
        {coop > 1 && <Chip tone="green">聯名協議導客 ×{coop.toFixed(2)}</Chip>}
      </div>
    </Card>
  );
}

export function Rivals() {
  const s = state.value;
  if (!s) return null;
  return (
    <>
      <Appeal s={s} />
      <NearbyMalls />
    </>
  );
}
