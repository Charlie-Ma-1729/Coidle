import { calendarDay } from "@coidle/shared";
import { moneyShort } from "../format";
import { Card } from "./ui";

export interface AvgRow {
  id: string;
  icon: string;
  name: string;
  days: { day: number; net: number }[];
}

const avg = (xs: number[]) => (xs.length === 0 ? null : Math.round(xs.reduce((a, b) => a + b, 0) / xs.length));

/** 平日／假日／全部的日均淨利，照全部日均由高到低（假日＝遊戲行事曆的休息日） */
export function avgNet(rows: AvgRow[]) {
  return rows
    .filter((r) => r.days.length > 0)
    .map((r) => {
      const off = r.days.map((d) => calendarDay(d.day).offDay);
      return {
        ...r,
        work: avg(r.days.filter((_, i) => !off[i]).map((d) => d.net)),
        off: avg(r.days.filter((_, i) => off[i]).map((d) => d.net)),
        all: avg(r.days.map((d) => d.net))!,
      };
    })
    .sort((a, b) => b.all - a.all);
}

function Num({ n }: { n: number | null }) {
  return <td class={n === null ? "dim" : n < 0 ? "neg" : "pos"}>{n === null ? "—" : moneyShort(n)}</td>;
}

export function AvgNetTable({ title, note, rows }: { title: string; note: string; rows: AvgRow[] }) {
  const list = avgNet(rows);
  if (list.length === 0) return null;
  return (
    <Card title={title} right={<span class="small dim">最多近 30 天</span>}>
      <table class="avg-net">
        <thead>
          <tr>
            <th>名稱</th>
            <th>平日</th>
            <th>假日</th>
            <th>日均</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id}>
              <th scope="row">
                {r.icon} {r.name}
                <small class="dim">{r.days.length} 天</small>
              </th>
              <Num n={r.work} />
              <Num n={r.off} />
              <Num n={r.all} />
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small dim">{note}</p>
    </Card>
  );
}
