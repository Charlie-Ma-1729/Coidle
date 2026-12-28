// 球賽轉播畫面：Pixi 場景＋電視轉播式的記分表（畫面左上的比分框、下方的逐局記分板）。
import { useEffect, useRef, useState } from "preact/hooks";
import type { SportsMatchView } from "@coidle/shared";
import type { BbEvent, ScEvent } from "../../../../../shared/src/game/sports/match";
import { SportsStage, type Frame, type StageData } from "./SportsStage";

export function Stage({ data, onFrame }: { data: StageData; onFrame?: (f: Frame) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<SportsStage | null>(null);
  useEffect(() => {
    const s = new SportsStage(host.current!, onFrame);
    stage.current = s;
    void s.start();
    return () => s.destroy();
  }, []);
  useEffect(() => stage.current?.set(data), [data]);
  return <div class="sp-stage" ref={host} />;
}

type MatchData = Extract<StageData, { mode: "bb" | "sc" }>;
const HITS = ["一安", "二安", "三安", "全壘打"];

export function Broadcast({ data }: { data: MatchData }) {
  const [frame, setFrame] = useState<Frame | null>(null);
  const m = data.match;
  // 換場時舊的畫格作廢
  const f = frame && frame.id === m?.id ? frame : null;
  return (
    <div class="sp-tv">
      <div class="sp-screen">
        <Stage data={data} onFrame={setFrame} />
        {m && (data.mode === "bb" ? <Baseball m={m} us={data.us} f={f} /> : <Soccer m={m} us={data.us} f={f} />)}
      </div>
      {m && (data.mode === "bb" ? <LineScore m={m} f={f} /> : <Goals m={m} f={f} />)}
    </div>
  );
}

const chip = (home: boolean, m: SportsMatchView, us: string) => <i class={`sp-chip${(m.homeName === us) === home ? " us" : ""}`} />;

/** 目前畫面上的事件：cur＝進行中的這一球，done＝已經揭曉的最後一筆 */
function split<E>(list: E[], f: Frame | null): { cur: E | null; done: E | null; upto: number } {
  if (!f || f.i < 0) return { cur: null, done: null, upto: -1 };
  const upto = f.shown ? f.i : f.i - 1;
  return { cur: list[f.i] ?? null, done: list[upto] ?? null, upto };
}

function Baseball({ m, us, f }: { m: SportsMatchView; us: string; f: Frame | null }) {
  const list: BbEvent[] = m.out.bb ?? [];
  const { cur, done } = split(list, f);
  // 壘上與出局數只看同一個半局
  const state = done && cur && done.inn === cur.inn && done.half === cur.half ? done : null;
  const outs = Math.min(3, state?.outs ?? 0);
  const bases = state && outs < 3 ? state.bases : 0;
  const score = done?.score ?? [0, 0];
  return (
    <>
      <div class="sp-bug">
        <div class="sp-bug-teams">
          {([[m.awayName, score[0], false], [m.homeName, score[1], true]] as const).map(([name, runs, home]) => (
            <div key={String(home)} class={cur && !f?.over && (cur.half === 1) === home ? "bat" : ""}>
              {chip(home, m, us)}
              <span>{name}</span>
              <b>{runs}</b>
            </div>
          ))}
        </div>
        <div class="sp-bug-state">
          <span>{f?.over ? "終場" : cur ? `${cur.inn} ${cur.half === 0 ? "▲" : "▼"}` : "開賽"}</span>
          <svg viewBox="0 0 34 22" aria-label={`壘上 ${[0, 1, 2].filter((n) => bases & (1 << n)).map((n) => `${n + 1} 壘`).join("、") || "無人"}`}>
            {([[26, 14], [17, 6], [8, 14]] as const).map(([x, y], n) => (
              <rect key={n} x={x - 5} y={y - 5} width="10" height="10" transform={`rotate(45 ${x} ${y})`} class={bases & (1 << n) ? "on" : ""} />
            ))}
          </svg>
          <span class="sp-outs" aria-label={`${outs} 出局`}>
            O {[0, 1].map((n) => <i key={n} class={outs > n ? "on" : ""} />)}
          </span>
        </div>
      </div>
      {cur && !f?.over && (
        <div class="sp-third">
          <span>打者 <b>{cur.bat}</b></span>
          <span>投手 <b>{cur.pit}</b></span>
        </div>
      )}
    </>
  );
}

/** 球場記分板：逐局得分、合計得分與安打 */
function LineScore({ m, f }: { m: SportsMatchView; f: Frame | null }) {
  const list: BbEvent[] = m.out.bb ?? [];
  const { cur, upto } = split(list, f);
  const seen = list.slice(0, upto + 1);
  const innings = Math.max(9, f?.over ? (list.at(-1)?.inn ?? 9) : (cur?.inn ?? 9));
  const rows = [[m.awayName, 0], [m.homeName, 1]] as const;
  return (
    <div class="sp-line-wrap">
      <table class="sp-line">
        <thead>
          <tr>
            <th />
            {Array.from({ length: innings }, (_, i) => <th key={i} class={!f?.over && cur?.inn === i + 1 ? "now" : ""}>{i + 1}</th>)}
            <th class="sum">R</th>
            <th class="sum">H</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, half]) => (
            <tr key={half}>
              <th>{name}</th>
              {Array.from({ length: innings }, (_, i) => {
                const part = seen.filter((e) => e.inn === i + 1 && e.half === half);
                // 主隊領先就不必打的半局記 X
                const skipped = f?.over && half === 1 && !list.some((e) => e.inn === i + 1 && e.half === 1) && list.some((e) => e.inn === i + 1);
                return <td key={i}>{part.length ? part.reduce((n, e) => n + e.runs, 0) : skipped ? "X" : ""}</td>;
              })}
              <td class="sum">{seen.filter((e) => e.half === half).reduce((n, e) => n + e.runs, 0)}</td>
              <td class="sum">{seen.filter((e) => e.half === half && HITS.includes(e.res)).length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Soccer({ m, us, f }: { m: SportsMatchView; us: string; f: Frame | null }) {
  const list: ScEvent[] = m.out.sc ?? [];
  const { cur, done } = split(list, f);
  const score = f?.over ? [m.out.home, m.out.away] : (done?.score ?? [0, 0]);
  return (
    <>
      <div class="sp-bug">
        <div class="sp-bug-teams">
          {([[m.homeName, score[0], true], [m.awayName, score[1], false]] as const).map(([name, goals, home]) => (
            <div key={String(home)}>
              {chip(home, m, us)}
              <span>{name}</span>
              <b>{goals}</b>
            </div>
          ))}
        </div>
        <div class="sp-bug-state">
          <span>{f?.over ? "終場" : cur ? (cur.min > 45 ? "下半場" : "上半場") : "開賽"}</span>
          {!f?.over && cur && <b class="sp-clock">{cur.min}′</b>}
        </div>
      </div>
      {cur && !f?.over && cur.res !== "進球" && f?.shown && <div class="sp-third"><span>{cur.res}　<b>{cur.who}</b></span></div>}
    </>
  );
}

/** 進球者與時間，主客各一欄 */
function Goals({ m, f }: { m: SportsMatchView; f: Frame | null }) {
  const list: ScEvent[] = m.out.sc ?? [];
  const { upto } = split(list, f);
  const goals = list.slice(0, upto + 1).filter((e) => e.res === "進球");
  return (
    <div class="sp-goals">
      {[0, 1].map((side) => (
        <div key={side}>
          <b>{side === 0 ? m.homeName : m.awayName}</b>
          {goals.filter((e) => e.side === side).map((e) => <span key={e.min}>⚽ {e.min}′ {e.who}</span>)}
        </div>
      ))}
    </div>
  );
}
