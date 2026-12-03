import { useEffect, useState } from "preact/hooks";
import { adminApi } from "./adminApi";
import { Badge, Card, fmtMoney } from "./kit";
import { errMsg, toast } from "../store";

interface Insurer {
  mallId: number;
  mallName: string;
  open: boolean;
  exposure: number;
  limit: number;
  policies: number;
  premiums: number;
  claims: number;
  lossRatio: number;
  advance: number;
  week: { prem: number; claim: number; net: number };
}
interface Lender {
  mallId: number;
  mallName: string;
  open: boolean;
  minGrade: string;
  outstanding: number;
  limit: number;
  interest: number;
  losses: number;
  defaults: number;
  loans: { borrower: number | null; name: string; principal: number; outstanding: number; dailyRate: number }[];
}
interface Group {
  groupId: number;
  group: string;
  treasury: number;
  malls: number;
  ventures: { key: string; name: string; cash: number; profit: number; assets: number; revenue: number; cost: number }[];
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** 金融與事業（唯讀）：玩家保險公司、玩家放款、各集團本部的事業 */
export function FinanceTab() {
  const [v, setV] = useState<{ insurers: Insurer[]; lenders: Lender[]; groups: Group[] } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [a, b, c] = await Promise.all([
          adminApi.get<{ insurers: Insurer[] }>("/insurance"),
          adminApi.get<{ lenders: Lender[] }>("/lending"),
          adminApi.get<{ groups: Group[] }>("/ventures"),
        ]);
        setV({ ...a, ...b, ...c });
      } catch (e) {
        toast(errMsg(e), "error");
      }
    })();
  }, []);

  if (!v) return <p class="ad-empty">載入中…</p>;
  return (
    <>
      <Card title="玩家保險公司" desc="承保額度、損失率、7 天淨流量與系統墊付。">
        {v.insurers.length === 0 ? (
          <p class="ad-empty">還沒有集團開辦保險業務。</p>
        ) : (
          <table class="ad-table num">
            <thead>
              <tr>
                <th>公司</th>
                <th>保單</th>
                <th>承保／上限</th>
                <th>保費／理賠</th>
                <th>損失率</th>
                <th>7 天淨額</th>
                <th>墊付未還</th>
              </tr>
            </thead>
            <tbody>
              {v.insurers.map((i) => (
                <tr key={i.mallId}>
                  <td>
                    {i.mallName} {!i.open && <Badge>停售</Badge>}
                  </td>
                  <td>{i.policies}</td>
                  <td>
                    {fmtMoney(i.exposure)}／{fmtMoney(i.limit)}
                  </td>
                  <td>
                    {fmtMoney(i.premiums)}／{fmtMoney(i.claims)}
                  </td>
                  <td>{pct(i.lossRatio)}</td>
                  <td>{fmtMoney(i.week.net)}</td>
                  <td>{i.advance > 0 ? <Badge tone="red">{fmtMoney(i.advance)}</Badge> : fmtMoney(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="玩家放款" desc="放款餘額、利息收入、呆帳與逐筆借款。">
        {v.lenders.length === 0 ? (
          <p class="ad-empty">還沒有集團開放放款。</p>
        ) : (
          <table class="ad-table num">
            <thead>
              <tr>
                <th>放款方</th>
                <th>最低評等</th>
                <th>餘額／上限</th>
                <th>利息收入</th>
                <th>呆帳</th>
                <th>借款人（本金／未還／日利率）</th>
              </tr>
            </thead>
            <tbody>
              {v.lenders.map((l) => (
                <tr key={l.mallId}>
                  <td>
                    {l.mallName} {!l.open && <Badge>停放</Badge>}
                  </td>
                  <td>{l.minGrade}</td>
                  <td>
                    {fmtMoney(l.outstanding)}／{fmtMoney(l.limit)}
                  </td>
                  <td>{fmtMoney(l.interest)}</td>
                  <td>
                    {fmtMoney(l.losses)}（{l.defaults} 筆）
                  </td>
                  <td>
                    {l.loans.length === 0
                      ? "—"
                      : l.loans.map((x, i) => (
                          <div key={i}>
                            {x.name}：{fmtMoney(x.principal)}／{fmtMoney(x.outstanding)}／{pct(x.dailyRate)}
                          </div>
                        ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="各集團事業" desc="集團本部的事業現況（最近一個遊戲日的營收與成本）。">
        {v.groups.length === 0 ? (
          <p class="ad-empty">還沒有集團。</p>
        ) : (
          <table class="ad-table num">
            <thead>
              <tr>
                <th>集團／事業</th>
                <th>現金</th>
                <th>累計損益</th>
                <th>資產數</th>
                <th>日營收</th>
                <th>日成本</th>
              </tr>
            </thead>
            <tbody>
              {v.groups.flatMap((g) => [
                <tr key={`g${g.groupId}`}>
                  <th colSpan={6}>
                    {g.group}（過半商場 {g.malls} 座・集團庫 {fmtMoney(g.treasury)}）
                  </th>
                </tr>,
                ...g.ventures.map((x) => (
                  <tr key={`${g.groupId}-${x.key}`}>
                    <td>{x.name}</td>
                    <td>{fmtMoney(x.cash)}</td>
                    <td>{fmtMoney(x.profit)}</td>
                    <td>{x.assets}</td>
                    <td>{fmtMoney(x.revenue)}</td>
                    <td>{fmtMoney(x.cost)}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
