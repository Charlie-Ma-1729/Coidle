// 自家場地「現在這一場」：場內場景、大螢幕、館內跑道間和轉播都從這裡取資料，過程與名次才會一致。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { COATS, WAKU_COLORS, lanesAt, metersAt, standingsAt, timeline, type KeibaBoard, type RaceView, type Timeline } from "@coidle/shared";
import { request } from "../../api";
import { PHASE_LABEL, programAt } from "./director";

export interface LiveHorse {
  no: number;
  /** 馬衣（框號色）與毛色 */
  silk: number;
  coat: number;
  /** 落後領先馬幾公尺 */
  gap: number;
  /** 離內欄的線位（和轉播同一個算法） */
  lane: number;
  /** 名次，0＝領先 */
  rank: number;
}

export interface LiveFrame {
  /** 跑道上現在的狀況：沒馬（含亮相圈中）、熱身、閘門、比賽中 */
  mode: "empty" | "parade" | "gate" | "race";
  /** 距發走秒數 */
  t: number;
  horses: LiveHorse[];
  /** 領先馬跑了幾公尺、離終點幾公尺（衝線後是負的） */
  lead: number;
  rest: number;
  /** 大螢幕播的畫面（跟著轉播，含重播）；沒在播比賽時是 null */
  screen: LiveHorse[] | null;
  label: string;
}

const hex = (c: string): number => parseInt(c.slice(1), 16);

function horsesAt(view: RaceView, tl: Timeline, t: number): { horses: LiveHorse[]; lead: number } {
  const order = standingsAt(tl, t);
  const lead = Math.max(...order.map((no) => metersAt(tl, no, t)));
  const lanes = lanesAt(tl, t);
  return {
    lead,
    horses: order.map((no, rank) => {
      const r = view.runners[no - 1]!;
      return { no, rank, silk: hex(WAKU_COLORS[r.waku - 1]!), coat: hex(COATS[r.coat]!), gap: lead - metersAt(tl, no, t), lane: lanes[no - 1]! };
    }),
  };
}

export function liveFrame(view: RaceView, tl: Timeline | null, nowMs: number): LiveFrame {
  const t = (nowMs - view.race.postMs) / 1000;
  const p = programAt(t, tl);
  const still = view.runners.map((r, i): LiveHorse => ({ no: r.no, rank: i, silk: hex(WAKU_COLORS[r.waku - 1]!), coat: hex(COATS[r.coat]!), gap: 0, lane: i * 0.85 }));
  const idle: LiveFrame = { mode: "empty", t, horses: [], lead: 0, rest: view.race.distance, screen: null, label: PHASE_LABEL[p.phase] };
  if (t < -180) return idle;
  if (t < -60) return { ...idle, mode: "parade", horses: still };
  // 截止後賽果資料還沒抓到時，先停在閘門
  if (t < 0 || !tl) return { ...idle, mode: "gate", horses: still };
  const screen = horsesAt(view, tl, p.raceT).horses;
  if (t > tl.duration + 10) return { ...idle, screen };
  const now = horsesAt(view, tl, t);
  return { mode: "race", t, horses: now.horses, lead: now.lead, rest: view.race.distance - now.lead, screen, label: PHASE_LABEL[p.phase] };
}

export interface VenueRace {
  view: RaceView | null;
  /** 伺服器時間 − 本機時間 */
  offset: { current: number };
  loaded: boolean;
  /** 給動畫每幀呼叫 */
  frame: () => LiveFrame | null;
}

/** name＝null 表示不用抓（還沒蓋跑道、或不是賽馬事業） */
export function useVenueRace(name: string | null): VenueRace {
  const [view, setView] = useState<RaceView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const offset = useRef(0);
  useEffect(() => {
    if (!name) return;
    let dead = false;
    const load = async () => {
      try {
        const board = await request<KeibaBoard>("GET", "/api/keiba");
        const race = board.races.find((r) => r.venue.name === name && r.postMs + 200_000 > board.nowMs);
        const v = race ? await request<RaceView>("GET", `/api/keiba/race/${race.id}`) : null;
        if (dead) return;
        if (v) offset.current = v.nowMs - Date.now();
        setView(v);
        setLoaded(true);
      } catch {
        /* 下一輪再試 */
      }
    };
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [name]);
  const tl = useMemo(() => (view?.replay ? timeline(view.replay.rated, view.race.distance, view.race.surface, view.race.going, view.replay.seed) : null), [view?.replay?.seed, view?.race.id]);
  const latest = useRef({ view, tl });
  latest.current = { view, tl };
  const frame = useRef(() => (latest.current.view ? liveFrame(latest.current.view, latest.current.tl, Date.now() + offset.current) : null));
  return { view, offset, loaded, frame: frame.current };
}
