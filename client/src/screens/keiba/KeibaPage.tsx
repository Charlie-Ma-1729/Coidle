// 競馬頁（全畫面）：賽程表、轉播、出馬表與買馬券。
import { useEffect, useRef, useState } from "preact/hooks";
import { BET_LIMIT, BET_TYPES, CUTOFF_SECONDS, STYLE_LABEL, expand, type BetType, type KeibaBoard, type RaceSummary, type RaceView } from "@coidle/shared";
import { request } from "../../api";
import { errMsg, toast, user } from "../../store";
import { money } from "../../format";
import { Broadcast, Chip } from "./Broadcast";
import { reminders, takeDue, toggleReminder } from "./reminders";

export function KeibaButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = setInterval(() => takeDue(Date.now()).forEach((r) => toast(`🏇 ${r.label} 的パドック要開始了`, "info")), 10_000);
    return () => clearInterval(id);
  }, []);
  if (!user.value) return null;
  return (
    <>
      <button type="button" class="gov-open keiba-open" onClick={() => setOpen(true)}>🏇 競馬</button>
      {open && <KeibaPage onClose={() => setOpen(false)} />}
    </>
  );
}

const countdown = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)} 時間 ${Math.floor((s % 3600) / 60)} 分` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** 遊戲時間 HH:MM 與日期 */
const gameTime = (r: RaceSummary): string => `${String(Math.floor(r.minute / 60)).padStart(2, "0")}:${String(r.minute % 60).padStart(2, "0")}`;
const gameDate = (day: number): string => {
  const d = new Date(day * 86_400_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${"日月火水木金土"[d.getUTCDay()]}）`;
};

function KeibaPage({ onClose }: { onClose: () => void }) {
  const [board, setBoard] = useState<KeibaBoard | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<RaceView | null>(null);
  const [venue, setVenue] = useState("");
  const [marked, setMarked] = useState(() => reminders());
  const [, setTick] = useState(0);
  const offset = useRef(0);

  const loadBoard = () =>
    request<KeibaBoard>("GET", "/api/keiba").then((b) => {
      offset.current = b.nowMs - Date.now();
      setBoard(b);
      // 預設看正在進行或下一場
      setSelected((s) => s ?? b.races.find((r) => r.postMs + 200_000 > b.nowMs)?.id ?? b.races[0]?.id ?? null);
    }, (e) => toast(errMsg(e), "error"));
  const loadRace = (id: string) =>
    request<RaceView>("GET", `/api/keiba/race/${id}`).then((v) => {
      offset.current = v.nowMs - Date.now();
      setView(v);
    }, (e) => toast(errMsg(e), "error"));

  useEffect(() => void loadBoard(), []);
  useEffect(() => {
    if (!selected) return;
    void loadRace(selected);
    const id = setInterval(() => void loadRace(selected), 4000);
    return () => clearInterval(id);
  }, [selected]);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const now = Date.now() + offset.current;
  const venues = board ? [...new Map(board.races.map((r) => [r.venue.id, r.venue.name])).entries()] : [];
  const list = board?.races.filter((r) => (venue ? r.venue.id === venue : true) && r.postMs + 200_000 > now).slice(0, 24) ?? [];
  // 大賽行事曆：未來一週的重賞
  const big = board?.races.filter((r) => ["G1", "G2", "G3", "重賞"].includes(r.grade) && r.postMs > now).slice(0, 8) ?? [];

  return (
    <div class="gov-page kb-page">
      <header class="gov-head">
        <h1>🏇 競馬</h1>
        {view && <span>錢包 {money(view.wallet)}</span>}
        <button type="button" onClick={onClose}>✕ 關閉</button>
      </header>

      <div class="kb-layout">
        <div class="kb-main">
          {view && view.race.id === selected ? <Broadcast key={view.race.id} view={view} offset={offset.current} /> : <p class="empty">載入中…</p>}
          {view && view.race.id === selected && <Betting view={view} now={now} onDone={(v) => setView(v)} />}
          {board?.win5 && board.win5.closesMs > now && <Win5 key={board.win5.day} open={board.win5} now={now} onDone={setBoard} />}
        </div>

        <aside class="kb-schedule">
          {big.length > 0 && (
            <>
              <h2>大賽行事曆</h2>
              {big.map((r) => {
                const on = marked.some((x) => x.id === r.id);
                return (
                  <div class="kb-big" key={r.id}>
                    <button type="button" class={selected === r.id ? "on" : ""} onClick={() => setSelected(r.id)}>
                      <b>{gameDate(r.day)}</b>
                      <span>
                        <i class="kb-grade">{r.grade}</i> {r.name}
                        <small>
                          {r.venue.name} {r.no}R {gameTime(r)}
                        </small>
                      </span>
                    </button>
                    <button type="button" class={on ? "on" : ""} aria-pressed={on} title="パドック開始時提醒" onClick={() => setMarked(toggleReminder({ id: r.id, label: `${r.venue.name} ${r.name}`, postMs: r.postMs }))}>
                      {on ? "🔔" : "🔕"}
                    </button>
                  </div>
                );
              })}
            </>
          )}
          <h2>賽程表（遊戲時間）</h2>
          <select value={venue} onChange={(e) => setVenue((e.target as HTMLSelectElement).value)}>
            <option value="">全部場地</option>
            {venues.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          {list.map((r, i) => (
            <div key={r.id}>
              {(i === 0 || list[i - 1]!.day !== r.day) && <h3>{gameDate(r.day)}</h3>}
              <button type="button" class={selected === r.id ? "on" : ""} onClick={() => setSelected(r.id)}>
                <b>{gameTime(r)}</b>
                <span>
                  {r.venue.name} {r.no}R
                  <small>
                    <i class="kb-grade">{r.grade}</i> {r.name}
                  </small>
                </span>
                <em>{r.postMs > now ? countdown(r.postMs - now) : "発走"}</em>
              </button>
            </div>
          ))}
          {board && board.bets.length > 0 && (
            <>
              <h2>我的馬券紀錄</h2>
              <p class="gov-note">
                購入 {money(board.bets.reduce((a, b) => a + b.stake, 0))}・払戻 {money(board.bets.reduce((a, b) => a + b.payout, 0))}
              </p>
              {board.bets.slice(0, 12).map((b) => (
                <button type="button" key={b.id} onClick={() => b.type !== "win5" && setSelected(b.raceId)}>
                  <span>
                    {b.label}
                    <small>
                      {b.type === "win5" ? "WIN5" : BET_TYPES[b.type].label} {b.combo.join("-")} {money(b.stake)}
                    </small>
                  </span>
                  <em>{b.status === "open" ? "未確定" : b.status === "won" ? money(b.payout) : "不的中"}</em>
                </button>
              ))}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Win5({ open, now, onDone }: { open: NonNullable<KeibaBoard["win5"]>; now: number; onDone: (b: KeibaBoard) => void }) {
  const [picks, setPicks] = useState<number[][]>(() => open.legs.map(() => []));
  const [busy, setBusy] = useState(false);
  const combos = picks.reduce((a, p) => a * p.length, 1);
  const toggle = (leg: number, n: number) => setPicks(picks.map((p, i) => (i !== leg ? p : p.includes(n) ? p.filter((x) => x !== n) : [...p, n])));
  const buy = async () => {
    setBusy(true);
    try {
      onDone(await request<KeibaBoard>("POST", "/api/keiba/win5", { day: open.day, picks, stake: 100 }));
      toast("WIN5 を購入しました", "info");
      setPicks(open.legs.map(() => []));
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };
  return (
    <section class="kb-bet">
      <h2>
        WIN5 {gameDate(open.day)}（締切まで {countdown(open.closesMs - now)}）
      </h2>
      {open.legs.map((leg, i) => (
        <div class="kb-controls" key={leg.id}>
          <b>{leg.label}</b>
          {Array.from({ length: leg.runners }, (_, k) => k + 1).map((n) => (
            <button type="button" key={n} class={picks[i]!.includes(n) ? "on" : ""} aria-pressed={picks[i]!.includes(n)} onClick={() => toggle(i, n)}>
              {n}
            </button>
          ))}
        </div>
      ))}
      <div class="gov-bid">
        <span>
          {combos} 組 × ¥100 ＝ {money(combos * 100)}
        </span>
        <button type="button" disabled={busy || combos === 0 || combos > BET_LIMIT.maxCombos} onClick={() => void buy()}>
          購入する
        </button>
      </div>
      <p class="gov-note">五場的冠軍全中才算中。返還率 70%。{open.carry > 0 && `累積獎金 ${money(open.carry)}。`}</p>
    </section>
  );
}

function Betting({ view, now, onDone }: { view: RaceView; now: number; onDone: (v: RaceView) => void }) {
  const [type, setType] = useState<BetType>("win");
  const [columns, setColumns] = useState<number[][]>([[], [], []]);
  const [box, setBox] = useState(false);
  const [stake, setStake] = useState("1000");
  const [odds, setOdds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const def = BET_TYPES[type];
  const numbers = type === "bracket" ? [...new Set(view.runners.map((r) => r.waku))] : view.runners.map((r) => r.no);
  const picks = box ? Array.from({ length: def.picks }, () => columns[0]!) : columns.slice(0, def.picks);
  const combos = expand(type, picks);
  const total = combos.length * (Number(stake) || 0);
  const open = now < view.race.postMs - CUTOFF_SECONDS * 1000;
  const key = `${type}:${combos.map((c) => c.join("-")).join(",")}`;

  useEffect(() => {
    if (combos.length === 0 || combos.length > 30) return setOdds([]);
    request<{ odds: number[] }>("POST", `/api/keiba/race/${view.race.id}/quote`, { type, combos }).then((r) => setOdds(r.odds), () => setOdds([]));
  }, [key, view.race.id]);

  const toggle = (col: number, n: number) => setColumns(columns.map((c, i) => (i !== col ? c : c.includes(n) ? c.filter((x) => x !== n) : [...c, n])));
  const buy = async () => {
    setBusy(true);
    try {
      onDone(await request<RaceView>("POST", `/api/keiba/race/${view.race.id}/bet`, { type, combos, stake: Number(stake) }));
      toast("馬券を購入しました", "info");
      setColumns([[], [], []]);
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };

  return (
    <section class="kb-bet">
      <h2>出馬表と投票{open ? `（締切まで ${countdown(view.race.postMs - CUTOFF_SECONDS * 1000 - now)}）` : "（締め切りました）"}</h2>
      <div class="kb-controls">
        {(Object.keys(BET_TYPES) as BetType[]).map((k) => (
          <button type="button" key={k} class={k === type ? "on" : ""} onClick={() => (setType(k), setColumns([[], [], []]))}>
            {BET_TYPES[k].label}
          </button>
        ))}
        {def.picks > 1 && (
          <label>
            <input type="checkbox" checked={box} onChange={(e) => setBox((e.target as HTMLInputElement).checked)} /> ボックス
          </label>
        )}
      </div>

      <div class="kb-table">
        <table>
          <thead>
            <tr>
              <th>馬番</th>
              <th>印</th>
              <th>馬名／騎手</th>
              <th>近走</th>
              <th>単勝</th>
              <th>複勝</th>
              {type !== "bracket" && Array.from({ length: box ? 1 : def.picks }, (_, i) => <th key={i}>{box || def.picks === 1 ? "選" : def.ordered ? `${i + 1}着` : `${i + 1}頭目`}</th>)}
            </tr>
          </thead>
          <tbody>
            {view.runners.map((r, i) => (
              <tr key={r.no}>
                <td><Chip r={r} small /></td>
                <td>{r.mark}</td>
                <td>
                  {r.name}
                  <small>
                    {r.sexAge} {r.jockey} {r.load}kg・{STYLE_LABEL[r.style]}・{r.weight}kg({r.weightDiff > 0 ? "+" : ""}
                    {r.weightDiff})
                  </small>
                </td>
                <td>{r.form.join("-")}</td>
                <td>{view.winOdds[i]!.toFixed(1)}</td>
                <td>{view.placeOdds[i]!.toFixed(1)}</td>
                {type !== "bracket" &&
                  Array.from({ length: box ? 1 : def.picks }, (_, c) => (
                    <td key={c}>
                      <input type="checkbox" aria-label={`${r.no} ${r.name}`} disabled={!open} checked={columns[c]!.includes(r.no)} onChange={() => toggle(c, r.no)} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {type === "bracket" &&
        Array.from({ length: box ? 1 : 2 }, (_, c) => (
          <div class="kb-controls" key={c}>
            {box ? "枠" : `${c + 1}つ目の枠`}
            {numbers.map((n) => (
              <button type="button" key={n} class={columns[c]!.includes(n) ? "on" : ""} onClick={() => toggle(c, n)}>{n}</button>
            ))}
          </div>
        ))}

      <div class="gov-bid">
        <span>{combos.length} 組 × 每組</span>
        <input type="number" min={BET_LIMIT.unit} step={BET_LIMIT.unit} value={stake} onInput={(e) => setStake((e.target as HTMLInputElement).value)} />
        <span>＝ {money(total)}</span>
        <button type="button" disabled={!open || busy || combos.length === 0} onClick={() => void buy()}>購入する</button>
      </div>
      {odds.length > 0 && (
        <p class="gov-note">
          賠率：{combos.map((c, i) => `${c.join("-")} ${odds[i]?.toFixed(1) ?? "-"}`).join("・")}
        </p>
      )}
      <p class="gov-note">賠率隨投注金額變動，以発走時為準。返還率 {Math.round(def.rate * 1000) / 10}%。</p>
    </section>
  );
}
