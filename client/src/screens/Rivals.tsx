import { PERSONA_BY_ID, PERSONA_IDS, playerScore, trafficFactors, trafficShares, trafficTotal, type PersonaId, type PublicMallState } from "@coidle/shared";
import { Card } from "../components/ui";
import { PERSONA_ICONS } from "../icons";
import { state } from "../store";
import { NearbyMalls } from "./NearbyMalls";

// 商戰：看自己商場對各客群的吸引力，以及附近的商場（活動會影響你）。2026-12 已移除固定的連鎖對手。

function Appeal({ s }: { s: PublicMallState }) {
  const shares = trafficShares(s);
  return (
    <Card title="📊 各客群的吸引力" right={<span class="small dim">評鑑分數 {playerScore(s).toFixed(1)}</span>}>
      <div class="stack">
        {PERSONA_IDS.map((p: PersonaId) => (
          <div key={p}>
            <div class="row between small">
              <span>
                {PERSONA_ICONS[p]} {PERSONA_BY_ID[p].name}
              </span>
              <span>
                <b>×{trafficTotal(s, p).toFixed(2)}</b>
                <span class="dim">・占來客約 {Math.round(shares[p] * 100)}%</span>
              </span>
            </div>
            <div class="small dim">
              {trafficFactors(s, p)
                .filter((f) => Math.abs(f.mult - 1) >= 0.005)
                .map((f) => `${f.label} ×${f.mult.toFixed(2)}`)
                .join("・")}
            </div>
          </div>
        ))}
        <p class="small dim">倍率是目前這一刻的各項加成相乘（天氣、節假日、活動會變），不含每天的隨機起伏；實際比例看營運日報。</p>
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
