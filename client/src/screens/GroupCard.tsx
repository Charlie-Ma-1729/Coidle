import { useState } from "preact/hooks";
import { MEMBER_RATES, memberShare, memberTier, type GroupCardRow, type PublicMallState } from "@coidle/shared";
import { Btn, Card, Chip } from "../components/ui";
import { request } from "../api";
import { money } from "../format";
import { errMsg, toast } from "../store";

type Hq = NonNullable<PublicMallState["hq"]>;

/** 集團共用會員：設定回饋率＋報表＋會員流動的動態示意圖（docs/group-membership.md） */
export function GroupCardCard({ hq }: { hq: Hq }) {
  const [busy, setBusy] = useState(false);
  const rate = hq.cardRate ?? 0;
  const rows = hq.card ?? [];
  const set = async (r: number) => {
    setBusy(true);
    try {
      await request("POST", `/api/groups/${hq.groupId}/card`, { rate: r });
      toast(r === 0 ? "集團共用會員已停止發放點數" : `集團共用會員回饋率 ${r}%`, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const total = rows.reduce((a, r) => a + r.count, 0);
  const points = rows.reduce((a, r) => a + r.points, 0);
  const cross = rows.reduce((a, r) => a + r.cross, 0);
  return (
    <Card title="🪪 集團共用會員" right={rate > 0 ? <Chip tone="green">回饋 {rate}%</Chip> : <Chip tone="amber">未開辦</Chip>}>
      <div class="stack">
        <p class="small dim">
          集團持股過半的商場共用一張會員卡：回饋率由掌權者統一設定；點數仍記在發點數的商場身上（它的負債、它兌換時付錢），在友店兌換的部分由它清算給友店。
          友店的會員有一部分也會來這裡消費，會員等級、客流與新入會都看合計；加入後友店加成約 7 遊戲日長滿。
        </p>
        <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {MEMBER_RATES.map((r) => (
            <Btn key={r} small kind={r === rate ? "primary" : undefined} disabled={busy || r === rate} onClick={() => set(r)}>
              {r === 0 ? "停止發放" : `${r}%`}
            </Btn>
          ))}
        </div>
        {rows.length > 0 && <CardFlow rows={rows} active={rate > 0} />}
        {rows.length > 0 && (
          <div class="group-kpis">
            <div>
              <small class="dim">集團會員合計</small>
              <b>{total.toLocaleString("en-US")} 人</b>
            </div>
            <div>
              <small class="dim">未使用點數（負債）</small>
              <b>{money(points)}</b>
            </div>
            <div>
              <small class="dim">昨日跨店清算</small>
              <b>{money(cross)}</b>
            </div>
          </div>
        )}
        {rows.length > 0 && (
          <table class="gcard-table">
            <thead>
              <tr>
                <th>商場</th>
                <th>會員</th>
                <th>友店加成</th>
                <th>等級</th>
                <th>點數負債</th>
                <th>昨日發／兌</th>
                <th>清算 付／收</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const eff = r.count + r.pool;
                const tier = memberTier(eff);
                return (
                  <tr key={r.id}>
                    <td>{r.name}{!r.linked && rate > 0 ? <small class="dim">（待同步）</small> : null}</td>
                    <td>{r.count.toLocaleString("en-US")}</td>
                    <td>+{r.pool.toLocaleString("en-US")}</td>
                    <td>{tier.icon} {tier.name}（占客 {Math.round(memberShare(eff) * 100)}%）</td>
                    <td>{money(r.points)}</td>
                    <td>{money(r.issued)} ／ {money(r.redeemed)}</td>
                    <td>{money(r.cross)} ／ {money(r.cleared)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {rows.length === 0 && <p class="small">旗下商場還沒有會員。先在持股過半的商場研發「會員與點數系統」，再選回饋率。</p>}
        <p class="small dim">離開規則：商場持股掉到過半以下，立刻退回單店會員（已發的點數仍是它自己的負債）；調整回饋率要間隔 1 遊戲日。</p>
      </div>
    </Card>
  );
}

/** 會員流動示意：商場是節點（大小＝會員合計），點數／清算的金幣沿連線流動，越多越密 */
function CardFlow({ rows, active }: { rows: GroupCardRow[]; active: boolean }) {
  const W = 560;
  const H = 190;
  const n = rows.length;
  const nodes = rows.map((r, i) => {
    if (n === 1) return { r, x: W / 2, y: H / 2 };
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { r, x: W / 2 + Math.cos(a) * 200 * Math.min(1, 0.55 + n * 0.1), y: H / 2 + Math.sin(a) * 66 };
  });
  const maxCount = Math.max(1, ...rows.map((r) => r.count + r.pool));
  const maxFlow = Math.max(1, ...rows.map((r) => r.cross));
  const edges: { a: (typeof nodes)[number]; b: (typeof nodes)[number]; flow: number }[] = [];
  for (const a of nodes) for (const b of nodes) if (a !== b && (n <= 4 || nodes.indexOf(b) === (nodes.indexOf(a) + 1) % n)) edges.push({ a, b, flow: a.r.cross / Math.max(1, n - 1) });
  return (
    <svg class="gcard-flow" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="共用會員的點數與清算流動示意">
      <defs>
        <radialGradient id="gcg" cx="50%" cy="40%">
          <stop offset="0%" stop-color="#ffd76a" />
          <stop offset="100%" stop-color="#e0902a" />
        </radialGradient>
      </defs>
      {edges.map(({ a, b, flow }, i) => {
        const id = `gce${i}`;
        const d = `M ${a.x} ${a.y} Q ${(a.x + b.x) / 2} ${(a.y + b.y) / 2 - 24} ${b.x} ${b.y}`;
        const dots = active ? Math.min(5, Math.max(1, Math.round((flow / maxFlow) * 4) + 1)) : 0;
        return (
          <g key={id}>
            <path id={id} d={d} fill="none" stroke="currentColor" stroke-opacity="0.25" stroke-width="2" stroke-dasharray="4 5" />
            {Array.from({ length: dots }, (_, k) => (
              <circle key={k} r="4" fill="url(#gcg)">
                <animateMotion dur={`${3 + (i % 3) * 0.7}s`} begin={`${(k * 3) / dots}s`} repeatCount="indefinite">
                  <mpath href={`#${id}`} />
                </animateMotion>
              </circle>
            ))}
          </g>
        );
      })}
      {nodes.map(({ r, x, y }) => {
        const rad = 14 + 18 * Math.sqrt((r.count + r.pool) / maxCount);
        return (
          <g key={r.id}>
            <circle cx={x} cy={y} r={rad} fill="#3a6ea5" fill-opacity="0.85" stroke="#9cc4ee" stroke-width="2">
              {active && <animate attributeName="r" values={`${rad};${rad + 3};${rad}`} dur="2.4s" repeatCount="indefinite" />}
            </circle>
            <text x={x} y={y + 4} text-anchor="middle" font-size="12" fill="#fff">
              {(r.count + r.pool).toLocaleString("en-US")}
            </text>
            <text x={x} y={y + rad + 14} text-anchor="middle" font-size="11" fill="currentColor">
              {r.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
