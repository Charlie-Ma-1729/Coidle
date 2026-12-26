// 電視轉播風格的畫面：Pixi 場景＋字卡。轉播頁與競馬場事業場景共用這一個元件。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Application } from "pixi.js";
import { CUTOFF_SECONDS, GOING_LABEL, WAKU_COLORS, metersAt, standingsAt, timeline, type BetType, type KeibaBetView, type RaceView, type Runner, type Timeline } from "@coidle/shared";
import { isWinner, BET_TYPES } from "@coidle/shared";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { money } from "../../format";
import { MANUAL_SHOTS, PHASE_LABEL, direct, programAt, wantedShot, type DirectorState, type Program, type Shot } from "./director";
import { RaceRenderer } from "./renderer";
import { poseAt, trackOf } from "./world";

const clockText = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

export function Chip({ r, small }: { r: Pick<Runner, "no" | "waku">; small?: boolean }) {
  return (
    <b class={`kb-chip${small ? " small" : ""}`} style={{ background: WAKU_COLORS[r.waku - 1], color: [2, 3, 4, 6].includes(r.waku) ? "#fff" : "#111" }}>
      {r.no}
    </b>
  );
}

/** 實況：依當下的比賽狀況組一句 */
function callOf(view: RaceView, tl: Timeline | null, p: Program, t: number): string {
  const name = (no: number) => view.runners[no - 1]!.name;
  if (p.phase === "soon") return "パドックは発走の11分前から。";
  if (p.phase === "paddock") return `${view.race.venue.name}、第${view.race.no}レースのパドックです。`;
  if (p.phase === "betting") return "投票受付中。締め切りは発走の1分前です。";
  if (p.phase === "parade") return "各馬、本馬場に入って返し馬に移ります。";
  if (p.phase === "load") return t < -20 ? "締め切りました。各馬、ゲートの後ろで輪乗りです。" : "ファンファーレ！ 奇数番から枠入りが進みます。";
  if (!tl) return "レースの映像を受信しています…";
  const order = standingsAt(tl, p.raceT);
  const [a, b] = order as [number, number];
  if (p.phase === "replay" || p.phase === "replaysky") return `もう一度ご覧ください。勝ったのは${tl.order[0]}番 ${name(tl.order[0]!)}。`;
  if (p.phase === "photo") return tl.finish[tl.order[1]! - 1]! - tl.finish[tl.order[0]! - 1]! < 0.08 ? "これは際どい！ 写真判定です。" : "着順を確認しています。";
  if (p.phase === "official" || p.phase === "after") return `${name(tl.order[0]!)}、ゴール！ 2着は${name(tl.order[1]!)}。`;
  if (p.raceT < 3) {
    const late = view.runners.filter((r) => tl.delay[r.no - 1]! > 0.5);
    return late.length ? `スタートしました！ ${late[0]!.name}は出遅れ！` : "スタートしました！ 各馬そろって飛び出しました。";
  }
  const rest = tl.distance - metersAt(tl, a, p.raceT);
  const gap = metersAt(tl, a, p.raceT) - metersAt(tl, b, p.raceT);
  const closer = order.slice(2, 8).find((no) => metersAt(tl, no, p.raceT) - metersAt(tl, no, p.raceT - 2) > metersAt(tl, a, p.raceT) - metersAt(tl, a, p.raceT - 2) + 2);
  if (rest < 300 && gap < 2) return `${name(a)}か！ ${name(b)}か！ 並んだ並んだ！`;
  if (rest < 400 && closer) return `大外から${name(closer)}！ ${name(closer)}が伸びてくる！`;
  if (rest < 400) return `${name(a)}が先頭！ リードは${Math.max(0.5, gap / 2.4).toFixed(1)}馬身！`;
  if (rest < tl.distance / 2) return `先頭は${name(a)}、2番手に${name(b)}。さあ勝負どころです。`;
  return `${name(a)}がハナを切りました。続いて${name(b)}、${name(order[2]!)}。`;
}

/** 依目前名次，這張馬券會不會中 */
const onTrack = (b: KeibaBetView, order: number[], waku: (n: number) => number): boolean => isWinner(b.type as BetType, b.combo, order, waku);

/** 原創號角與蹄聲（WebAudio 合成） */
function fanfare(ac: AudioContext): void {
  [392, 523, 659, 523, 784, 659, 784, 1047].forEach((f, i) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    const at = ac.currentTime + i * 0.22;
    o.type = "sawtooth";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.07, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + (i === 7 ? 0.9 : 0.2));
    o.connect(g).connect(ac.destination);
    o.start(at);
    o.stop(at + 1);
  });
}
function hoof(ac: AudioContext): void {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = "triangle";
  o.frequency.value = 70 + Math.random() * 50;
  g.gain.setValueAtTime(0.09, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.07);
  o.connect(g).connect(ac.destination);
  o.start();
  o.stop(ac.currentTime + 0.08);
}

export function Broadcast({ view, offset }: { view: RaceView; offset: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState<Shot | null>(null);
  const [follow, setFollow] = useState<number | null>(null);
  const [sound, setSound] = useState(false);
  const [, setFrame] = useState(0);
  const audio = useRef<AudioContext | null>(null);
  const director = useRef<DirectorState>({ shot: "paddock", since: 0 });
  const lastPhase = useRef("");
  /** 重看パドック：按下的時間 */
  const rewind = useRef(0);

  const track = useMemo(() => trackOf(view.race.venue), [view.race.venue.id]);
  const tl = useMemo(() => (view.replay ? timeline(view.replay.rated, view.race.distance, view.race.surface, view.race.going, view.replay.seed) : null), [view.replay?.seed, view.race.id]);

  const now = () => {
    const t = (Date.now() + offset - view.race.postMs) / 1000;
    if (rewind.current) {
      const again = -660 + (Date.now() - rewind.current) / 1000;
      // パドック播完、或快開跑了就回到直播
      if (again < -480 && t >= -480 && t < -60) return { t: again, p: { phase: "paddock" as const, raceT: 0 }, shot: "paddock" as Shot };
      rewind.current = 0;
    }
    const p = programAt(t, tl);
    const want = manual ?? wantedShot(p, tl, track);
    const changed = lastPhase.current !== p.phase;
    lastPhase.current = p.phase;
    director.current = manual ? { shot: manual, since: t } : direct(director.current, want, t, changed);
    return { t, p, shot: director.current.shot };
  };
  const live = useRef(now);
  live.current = now;
  const data = useRef({ view, tl, track, follow });
  data.current = { view, tl, track, follow };

  useEffect(() => {
    let app: Application | null = null;
    let gone = false;
    const el = host.current!;
    lifeBegin();
    const a = new Application();
    void a.init({ resizeTo: el, antialias: true, autoDensity: true, resolution: Math.min(2, window.devicePixelRatio || 1), background: 0x0b1230 }).then(
      () => {
        if (gone) {
          lifeEnd(a);
          retireApp(a, true, { children: true });
          return;
        }
        lifeEnd(a);
        app = a;
        el.appendChild(a.canvas);
        const scene = new RaceRenderer();
        a.stage.addChild(scene.root);
        a.ticker.add((tick) => {
          const { view: v, tl: line, track: tr, follow: f } = data.current;
          const { t, p, shot } = live.current();
          scene.draw({ track: tr, runners: v.runners, tl: line, distance: v.race.distance, dirt: v.race.surface === "dirt", going: v.race.going, night: !!v.race.venue.night, shot, raceT: p.raceT, clock: (Date.now() + offset) / 1000 % 100_000, t, follow: f }, a.screen.width, a.screen.height, tick.deltaMS / 1000);
        });
      },
      () => lifeEnd(null),
    );
    return () => {
      gone = true;
      if (app) retireApp(app, true, { children: true });
    };
  }, []);

  // 字卡每 0.2 秒更新一次
  useEffect(() => {
    const id = setInterval(() => setFrame((n) => n + 1), 200);
    return () => clearInterval(id);
  }, []);

  const { t, p, shot } = now();
  const running = !!tl && p.phase === "race" && p.raceT > 0.5;

  const played = useRef("");
  useEffect(() => {
    if (!sound) return;
    const ac = (audio.current ??= new AudioContext());
    if (p.phase === "load" && t >= -20 && played.current !== view.race.id) {
      played.current = view.race.id;
      fanfare(ac);
    }
    if (running) hoof(ac);
  });

  const order = tl ? standingsAt(tl, p.raceT) : null;
  const lead = order && tl ? metersAt(tl, order[0]!, p.raceT) : 0;
  const rest = tl ? Math.max(0, tl.distance - lead) : view.race.distance;
  const waku = (n: number) => view.runners[n - 1]!.waku;
  const byPopularity = view.runners.map((r, i) => ({ r, odds: view.winOdds[i]! })).sort((a, b) => a.odds - b.odds);
  const paddockNo = follow ?? (Math.floor(((Date.now() + offset) / 1000 % 100_000) / 14) % view.runners.length) + 1;
  const shown = view.runners[paddockNo - 1]!;
  const winTime = tl ? tl.finish[tl.order[0]! - 1]! : 0;
  const showTime = running && p.raceT > 2;
  const lastTime = tl && (p.phase === "after" || p.phase === "photo" || p.phase === "official");

  return (
    <div class="kb">
      <div class={`kb-screen${p.phase === "replay" || p.phase === "replaysky" ? " replay" : ""}`}>
        <div class="kb-canvas" ref={host} />

        <div class="kb-info">
          <strong>
            {view.race.venue.name} {view.race.no}R
          </strong>
          <span>
            <i class="kb-grade">{view.race.grade}</i> {view.race.name}
          </span>
          <small>
            {view.race.surface === "turf" ? "芝" : "ダート"}
            {view.race.distance}m・馬場 {GOING_LABEL[view.race.going]}・{view.race.venue.turn === "left" ? "左" : "右"}回り
          </small>
        </div>

        <div class="kb-phase">
          {p.phase === "race" ? <span class="live">LIVE</span> : null}
          {PHASE_LABEL[p.phase]}
          {t < 0 && <b> 発走まで {Math.floor(-t / 60)}:{String(Math.floor(-t % 60)).padStart(2, "0")}</b>}
          {showTime && <b> {clockText(Math.min(p.raceT, winTime))}</b>}
          {running && rest > 0 && rest < view.race.distance - 100 && <b> 残り{Math.ceil(rest / 100) * 100}m</b>}
        </div>

        {tl && (running || lastTime) && (
          <svg class="kb-map" viewBox="-0.5 -0.5 101 51">
            <rect x="6" y="6" width="88" height="38" rx="19" fill="none" stroke="#fff" stroke-width="2.5" opacity="0.7" />
            {(order ?? []).slice().reverse().map((no) => {
              const q = poseAt(track, metersAt(tl, no, p.raceT) - view.race.distance, 0).pos;
              const w = track.straight + track.radius * 2;
              return <circle key={no} cx={50 + (q.x / w) * 88} cy={44 - (q.y / (track.radius * 2)) * 38} r="2.2" fill={WAKU_COLORS[waku(no) - 1]} stroke="#000" stroke-width="0.5" />;
            })}
          </svg>
        )}

        {(p.phase === "paddock" || (p.phase === "betting" && shot === "paddock")) && (
          <div class="kb-card kb-lower">
            <Chip r={shown} />
            <div>
              <strong>{shown.name}</strong>
              <small>
                {shown.sexAge}・{shown.jockey} {shown.load}kg・馬体重 {shown.weight}kg（{shown.weightDiff > 0 ? "+" : ""}
                {shown.weightDiff}）・近走 {shown.form.join("-")}
              </small>
            </div>
            <b>単勝 {view.winOdds[shown.no - 1]!.toFixed(1)}</b>
          </div>
        )}

        {p.phase === "betting" && (
          <div class="kb-board kb-side">
            <h4>単勝人気</h4>
            {byPopularity.slice(0, 8).map(({ r, odds }, i) => (
              <div key={r.no}>
                <span>{i + 1}</span>
                <Chip r={r} small />
                <em>{r.name}</em>
                <b>{odds.toFixed(1)}</b>
              </div>
            ))}
          </div>
        )}

        {order && running && (
          <div class="kb-order">
            {order.map((no) => (
              <Chip key={no} r={view.runners[no - 1]!} small />
            ))}
          </div>
        )}

        {(p.phase === "official" || p.phase === "photo") && tl && (
          <div class={`kb-board kb-result${p.phase === "photo" ? " pending" : ""}`}>
            <h4>{p.phase === "photo" ? "審議・写真判定中" : "確定"}</h4>
            {tl.order.slice(0, 5).map((no, i) => (
              <div key={no}>
                <span>{i + 1}着</span>
                <Chip r={view.runners[no - 1]!} small />
                <em>{view.runners[no - 1]!.name}</em>
                <b>{i === 0 ? clockText(tl.finish[no - 1]!) : `+${(tl.finish[no - 1]! - winTime).toFixed(2)}`}</b>
              </div>
            ))}
            {p.phase === "official" && view.result && (
              <p>
                {view.result.payouts.map((x) => (
                  <span key={`${x.type}-${x.combo.join("-")}`}>
                    {BET_TYPES[x.type].label} {x.combo.join("-")} {money(Math.floor(x.odds * 100))}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {(p.phase === "replay" || p.phase === "replaysky") && <div class="kb-replay">REPLAY</div>}
        <div class="kb-call">{callOf(view, tl, p, t)}</div>
      </div>

      {view.bets.length > 0 && (
        <div class="kb-tickets">
          {view.bets.map((b) => (
            <span key={b.id} class={b.status === "won" ? "won" : b.status === "lost" ? "lost" : order && running && onTrack(b as never, order, waku) ? "hot" : ""}>
              🎫 {b.type === "win5" ? "WIN5" : BET_TYPES[b.type].label} {b.combo.join("-")} {money(b.stake)}
              {b.status === "won" ? `・払戻 ${money(b.payout)}` : b.status === "lost" ? "・不的中" : order && running ? (onTrack(b as never, order, waku) ? "・的中圏内！" : "・圏外") : ""}
            </span>
          ))}
        </div>
      )}

      <div class="kb-controls">
        {((Date.now() + offset - view.race.postMs) / 1000 >= -480 && (Date.now() + offset - view.race.postMs) / 1000 < -60) && (
          <button type="button" onClick={() => (rewind.current = rewind.current ? 0 : Date.now())}>⏪ 重看パドック</button>
        )}
        <button type="button" class={manual === null ? "on" : ""} onClick={() => setManual(null)}>自動導播</button>
        {MANUAL_SHOTS.map((s) => (
          <button type="button" key={s.id} class={manual === s.id ? "on" : ""} onClick={() => setManual(s.id)}>
            {s.label}
          </button>
        ))}
        <select value={follow ?? ""} onChange={(e) => setFollow(Number((e.target as HTMLSelectElement).value) || null)}>
          <option value="">追蹤：不指定</option>
          {view.runners.map((r) => (
            <option key={r.no} value={r.no}>
              追蹤 {r.no} {r.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setSound(!sound)}>{sound ? "🔊 有聲" : "🔇 靜音"}</button>
        {t < -CUTOFF_SECONDS && <small>締切前不會有賽果資料。</small>}
      </div>
    </div>
  );
}
