// 出馬表：每匹馬一列，點開看那匹馬的資料；確定後附著順與派彩。
import { useState } from "preact/hooks";
import { BET_TYPES, GOING_LABEL, STYLE_LABEL, type RaceView, type Runner } from "@coidle/shared";
import { money } from "../../format";
import { Chip } from "./Broadcast";
import { COAT_NAMES, recordText } from "./Horses";

const diff = (n: number): string => (n > 0 ? `+${n}` : String(n));

export function RaceCard({ view, onHorse }: { view: RaceView; onHorse: (id: number) => void }) {
  const [open, setOpen] = useState(0);
  const popular = [...view.winOdds].sort((a, b) => a - b);
  const horse = view.runners.find((r) => r.no === open);
  return (
    <div>
      {view.result && <Result view={view} />}
      <p class="gov-note">馬場 {GOING_LABEL[view.race.going]}。點一匹馬看詳細資料。</p>
      <div class="kb-list">
        {view.runners.map((r, i) => (
          <div key={r.no}>
            <button type="button" class={`kb-row kb-horse ${open === r.no ? "on" : ""}`} aria-expanded={open === r.no} onClick={() => setOpen(open === r.no ? 0 : r.no)}>
              <Chip r={r} small />
              <strong>{r.mark}</strong>
              <span>
                {r.name}
                <small>
                  {r.sexAge}・{r.load}kg {r.jockey}
                </small>
              </span>
              <em>
                {view.winOdds[i]!.toFixed(1)}
                <small>{popular.indexOf(view.winOdds[i]!) + 1}熱門</small>
              </em>
            </button>
            {horse && open === r.no && <HorseDetail r={horse} win={view.winOdds[i]!} place={view.placeOdds[i]!} onHorse={onHorse} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function HorseDetail({ r, win, place, onHorse }: { r: Runner; win: number; place: number; onHorse: (id: number) => void }) {
  const rows: [string, string][] = [
    ["框號・馬號", `${r.waku}框 ${r.no}番`],
    ["性別年齡・毛色", `${r.sexAge}・${COAT_NAMES[r.coat] ?? "-"}`],
    ["騎手・負重", `${r.jockey}・${r.load}kg`],
    ["馬體重（較上場）", `${r.weight}kg（${diff(r.weightDiff)}）`],
    ["跑法", STYLE_LABEL[r.style]],
    ["調教師", r.trainer ?? "-"],
    ["父／母", `${r.sire ?? "-"}／${r.dam ?? "-"}`],
    ["外祖父", r.damsire ?? "-"],
    ["生涯成績", r.record ? recordText(r.record) : "-"],
    ["近3走の名次（新→舊）", r.form.length ? r.form.join("名・") + "名" : "首次出賽"],
    ["單勝／複勝", `${win.toFixed(1)}／${place.toFixed(1)}`],
  ];
  return (
    <dl class="kb-detail">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
      {r.horse !== undefined && (
        <button type="button" class="kb-row" onClick={() => onHorse(r.horse!)}>
          看完整戰績 ›
        </button>
      )}
    </dl>
  );
}

function Result({ view }: { view: RaceView }) {
  const result = view.result!;
  const name = (no: number) => view.runners[no - 1]!;
  return (
    <section class="kb-result-sheet">
      <h3>名次・派彩（確定）</h3>
      <p>
        {result.order.slice(0, 5).map((no, i) => (
          <span key={no}>
            {i + 1}名 <Chip r={name(no)} small /> {name(no).name}
          </span>
        ))}
      </p>
      <div class="kb-table">
        <table>
          <tbody>
            {result.payouts.map((p) => (
              <tr key={`${p.type}-${p.combo.join("-")}`}>
                <td>{BET_TYPES[p.type].label}</td>
                <td>{p.combo.join("-")}</td>
                <td>{money(Math.round(p.odds * 100))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
