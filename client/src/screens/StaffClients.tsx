// 派遣客戶：現有契約（派了幾人、剩幾天）與新邀約。
import { STAFF_JOBS, STAFF_JOB_IDS, hasCert, dayOfTick, staffFill, type PublicMallState, type StaffingState } from "@coidle/shared";
import { Btn, Card, Chip } from "../components/ui";
import { run } from "../store";
import { money } from "../format";

export function StaffClients({ s, v }: { s: PublicMallState; v: StaffingState }) {
  if (!v.contracts) return null;
  const day = dayOfTick(s.tick);
  const { filled, idle } = staffFill(v);
  return (
    <Card title="🤝 派遣客戶" right={<Chip tone={idle > 0 ? "amber" : "green"}>{`閒置 ${idle} 人`}</Chip>}>
      <div class="stack">
        {v.contracts.length === 0 && <p class="small dim">沒有客戶：登錄的人只能接日雇零工。</p>}
        {v.contracts.map((c, i) => (
          <div key={c.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <small>
              <b>{c.client}</b>{c.job ? `・${STAFF_JOBS[c.job].name}` : ""}　{filled[i]}／{c.heads} 人・單價 ×{c.rate.toFixed(2)}
            </small>
            <small class="dim">剩 {Math.max(0, c.until - day)} 天</small>
          </div>
        ))}
        {(v.offers ?? []).length > 0 && <b>新的邀約</b>}
        {(v.offers ?? []).map((o) => (
          <div key={o.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <small>
              {o.client}{o.job ? `（${STAFF_JOBS[o.job].name}）` : ""}：{o.heads} 人・單價 ×{o.rate.toFixed(2)}・{Math.max(0, o.until - day)} 天內回覆
            </small>
            <Btn small kind="primary" disabled={idle < o.heads || (!!o.job && !hasCert(v, o.job))} title={o.job && !hasCert(v, o.job) ? "要先開研修講座" : ""} onClick={() => run({ type: "staffingOps", accept: o.id }, `已接下 ${o.client}`)}>
              接下
            </Btn>
          </div>
        ))}
        <b>研修講座（開了才接得到該職種）</b>
        <div class="row wrap">
          {STAFF_JOB_IDS.map((j) => (
            <Btn key={j} small kind="ghost" disabled={hasCert(v, j)} onClick={() => run({ type: "staffingOps", cert: j }, "講座開課")}>
              {hasCert(v, j) ? "✅" : "🎓"} {STAFF_JOBS[j].name}・單價 ×{STAFF_JOBS[j].mult}
              {hasCert(v, j) ? "" : `・${money(STAFF_JOBS[j].cert)}`}
            </Btn>
          ))}
        </div>
      </div>
    </Card>
  );
}
