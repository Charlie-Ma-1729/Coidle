// 集團財務：合併損益、資產負債、30 天趨勢、借款（docs/reality-overhaul-plan.md §4.2）。
import { ALL_VENTURE_BY_KIND, GROUP_FIN, GROUP_LOANS, dayOfTick, groupReport, groupLoanDue, type GroupLoanKind, type PublicMallState } from "@coidle/shared";
import { useState } from "preact/hooks";
import { Btn, Card, Chip, Field } from "../components/ui";
import { money } from "../format";
import { run } from "../store";

function Trend({ data }: { data: number[] }) {
  const max = Math.max(1, ...data.map(Math.abs));
  return (
    <svg viewBox={`0 0 ${data.length * 10} 80`} style={{ width: "100%", height: 80 }} role="img" aria-label="近 30 天事業淨利">
      <line x1="0" x2={data.length * 10} y1="40" y2="40" stroke="#555b75" />
      {data.map((n, i) => {
        const h = (Math.abs(n) / max) * 38;
        return <rect key={i} x={i * 10 + 1} width="8" y={n >= 0 ? 40 - h : 40} height={h} fill={n >= 0 ? "#4fd18b" : "#ff6b6b"} />;
      })}
    </svg>
  );
}

export function GroupFinanceCard({ s }: { s: PublicMallState }) {
  const [kind, setKind] = useState<GroupLoanKind>("working");
  const [amount, setAmount] = useState("");
  if (!s.group || s.group.treasury === undefined) return null;
  const r = groupReport(s);
  const day = dayOfTick(s.tick);
  const n = Math.floor(Number(amount) || 0);
  const ban = (s.group.loanBanUntil ?? 0) > day;
  return (
    <>
      <Card title="📊 集團財務" right={<Chip tone={r.net >= 0 ? "green" : "red"}>{`30 天淨利 ${money(r.net)}`}</Chip>}>
        <div class="stack">
          <Trend data={r.daily} />
          <table class="small" style={{ width: "100%", textAlign: "right" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>事業（近 30 天）</th>
                <th>營收</th>
                <th>成本</th>
                <th>淨利</th>
                <th>現金</th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l) => (
                <tr key={l.key}>
                  <td style={{ textAlign: "left" }}>{s.ventures && (s.ventures as Record<string, { name?: string }>)[l.key]?.name || `${ALL_VENTURE_BY_KIND[l.key.split("#")[0]!]?.name ?? l.key}${l.key.includes("#") ? ` ${l.key.split("#")[1]}` : ""}`}</td>
                  <td>{money(l.revenue)}</td>
                  <td>{money(l.cost)}</td>
                  <td style={{ color: l.revenue >= l.cost ? "#4fd18b" : "#ff6b6b" }}>{money(l.revenue - l.cost)}</td>
                  <td>{money(l.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div class="small">
            {[
              ["現金（集團庫＋事業）", money(r.cash)],
              ["事業資產（回收價值）", money(r.assets)],
              ["借款", money(r.debt)],
              ["淨值", money(r.worth)],
              ...(r.runway !== null ? [["照目前虧損，現金撐", `${r.runway} 天`]] : []),
            ].map(([k, val]) => (
              <div key={k} class="row" style={{ justifyContent: "space-between" }}>
                <span>{k}</span>
                <b>{val}</b>
              </div>
            ))}
          </div>
        </div>
      </Card>
      <Card title="🏦 集團借款" right={<Chip tone="dim">{`可借 ${money(r.available)}`}</Chip>}>
        <div class="stack">
          {s.group.arrears && <p class="small" style={{ color: "#ff6b6b" }}>逾期 {money(s.group.arrears.amount)}，再 {Math.max(0, GROUP_FIN.restructureAfter - (day - s.group.arrears.since))} 天沒補上就重整（變賣事業）。</p>}
          {(s.group.loans ?? []).map((l) => (
            <div key={l.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <small>
                {GROUP_LOANS[l.kind].name}：剩 {money(l.left)}／{money(l.principal)}・每天約 {money(groupLoanDue(l))}
              </small>
              <Btn small kind="ghost" disabled={(s.group!.treasury ?? 0) < l.left} onClick={() => run({ type: "groupRepay", id: l.id, amount: l.left }, "已還清")}>
                還清
              </Btn>
            </div>
          ))}
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {(Object.keys(GROUP_LOANS) as GroupLoanKind[]).map((k) => (
              <Btn key={k} small kind={kind === k ? "primary" : "ghost"} onClick={() => setKind(k)}>
                {GROUP_LOANS[k].name}
              </Btn>
            ))}
          </div>
          <small class="dim">
            {GROUP_LOANS[kind].blurb} 日利率 {(GROUP_LOANS[kind].rate * 100).toFixed(3)}%・{GROUP_LOANS[kind].termDays} 天。額度看事業資產與最近獲利；錢進集團庫。
          </small>
          <Field label="金額">
            <input type="number" inputMode="numeric" value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
          </Field>
          <div class="row" style={{ gap: 6 }}>
            <Btn small kind="ghost" onClick={() => setAmount(String(r.available))}>
              借滿
            </Btn>
            <Btn small kind="primary" disabled={ban || n < GROUP_FIN.minLoan || n > r.available} onClick={() => run({ type: "groupBorrow", kind, amount: n }, "款項已入集團庫").then((ok) => ok && setAmount(""))}>
              {ban ? "重整後暫停放款" : "借款"}
            </Btn>
          </div>
        </div>
      </Card>
    </>
  );
}
