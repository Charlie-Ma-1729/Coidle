// 比賽模擬（決定性）：棒球逐打席、足球逐次進攻。事件列表給畫面轉播。
import { rng, type Player } from "./players";

export interface Side {
  players: Player[];
  style: string;
  /** 主場加成（實力點數） */
  boost: number;
}
export interface BbEvent {
  inn: number;
  /** 0＝客隊進攻、1＝主隊進攻 */
  half: 0 | 1;
  bat: string;
  pit: string;
  res: "一安" | "二安" | "三安" | "全壘打" | "保送" | "三振" | "滾地" | "飛球" | "雙殺";
  runs: number;
  outs: number;
  bases: number;
  score: [number, number];
}
export interface ScEvent {
  min: number;
  side: 0 | 1;
  res: "進球" | "撲救" | "偏出" | "中柱" | "黃牌" | "受傷";
  who: string;
  score: [number, number];
}
export interface MatchOut {
  home: number;
  away: number;
  bb?: BbEvent[];
  sc?: ScEvent[];
  /** 出賽者與本場的成績（打者全壘打、勝投、進球） */
  apps: number[];
  stats: number[];
  hurt: number[];
  /** 勝隊中途落後過 */
  comeback?: boolean;
}

const best = (list: Player[], n: number): Player[] => [...list].sort((a, b) => b.ovr - a.ovr || a.id - b.id).slice(0, n);
/** 上場名單：受傷的不算；外籍最多 foreignMax 人 */
export function fit(players: Player[], day: number, foreignMax = 5): Player[] {
  let f = 0;
  return best(players.filter((p) => (p.hurt ?? 0) <= day && !p.dev && !p.farm), players.length).filter((p) => !p.foreign || ++f <= foreignMax);
}

export function lineupBb(side: Side, day: number, gameNo: number): { pitchers: Player[]; batters: Player[] } {
  const all = fit(side.players, day);
  const arms = best(all.filter((p) => p.pos === "投"), 12);
  const starter = arms[gameNo % Math.max(1, Math.min(6, arms.length))];
  const pen = arms.slice(6, 10).concat(arms.slice(0, 1));
  const hitters = all.filter((p) => p.pos !== "投");
  const catcher = best(hitters.filter((p) => p.pos === "捕"), 1);
  const rest = best(hitters.filter((p) => !catcher.includes(p)), 8);
  return { pitchers: [starter ?? all[0]!, ...pen].filter(Boolean), batters: [...rest, ...catcher].slice(0, 9) };
}

export function playBaseball(home: Side, away: Side, seed: number, day: number, gameNo: number, keep: boolean): MatchOut {
  const r = rng(seed);
  const sides = [away, home];
  const ups = sides.map((s) => lineupBb(s, day, gameNo));
  const at = [0, 0];
  const score: [number, number] = [0, 0];
  const events: BbEvent[] = [];
  const trailed = [false, false];
  const stats: number[] = [];
  for (let inn = 1; inn <= 12; inn++) {
    for (const half of [0, 1] as const) {
      if (half === 1 && inn >= 9 && score[1] > score[0]) continue;
      const off = sides[half]!;
      const def = sides[1 - half]!;
      const pens = ups[1 - half]!.pitchers;
      const pit = inn <= 6 ? pens[0]! : pens[1 + ((inn - 7) % Math.max(1, pens.length - 1))] ?? pens[0]!;
      let outs = 0;
      let bases = 0; // bit0＝一壘
      while (outs < 3) {
        const order = ups[half]!.batters;
        const bat = order[at[half]!++ % order.length]!;
        const edge = (bat.ovr + off.boost - (pit.ovr + def.boost) - (def.style === "pitching" ? 4 : 0)) / 100;
        const hr = 0.022 * (1 + edge * 2.2) * (off.style === "power" ? 1.35 : off.style === "small" ? 0.6 : 1);
        const hit = 0.21 * (1 + edge * 0.9) * (off.style === "power" ? 0.92 : off.style === "small" ? 1.06 : 1);
        const walk = 0.085 * (1 + edge);
        const k = 0.2 * (1 - edge);
        const u = r();
        let res: BbEvent["res"];
        let runs = 0;
        const advance = (n: number, walkOnly = false) => {
          if (walkOnly) {
            if (bases === 7) runs++;
            else if ((bases & 3) === 3) bases = 7;
            else if (bases & 1) bases |= 2;
            bases |= 1;
            return;
          }
          let b = (bases << n) | (1 << (n - 1));
          for (let i = 3; i < 7; i++) if (b & (1 << i)) runs++;
          bases = b & 7;
        };
        if (u < hr) {
          res = "全壘打";
          runs = 1 + [0, 1, 2].filter((i) => bases & (1 << i)).length;
          bases = 0;
          stats.push(bat.id);
        } else if (u < hr + hit) {
          const v = r();
          res = v < 0.74 ? "一安" : v < 0.96 ? "二安" : "三安";
          advance(res === "一安" ? 1 : res === "二安" ? 2 : 3);
        } else if (u < hr + hit + walk) {
          res = "保送";
          advance(1, true);
        } else if (u < hr + hit + walk + k) {
          res = "三振";
          outs++;
        } else if (r() < 0.55) {
          if (bases & 1 && outs < 2 && r() < (off.style === "small" ? 0.1 : 0.22)) {
            res = "雙殺";
            outs += 2;
            bases &= ~1;
          } else {
            res = "滾地";
            outs++;
          }
        } else {
          res = "飛球";
          outs++;
          if (outs < 3 && bases & 4 && r() < 0.6) {
            runs++;
            bases &= ~4;
          }
        }
        score[half] += runs;
        if (score[0] !== score[1]) trailed[score[0] > score[1] ? 1 : 0] = true;
        if (keep) events.push({ inn, half, bat: bat.name, pit: pit.name, res, runs, outs: Math.min(3, outs), bases, score: [score[0], score[1]] });
        if (half === 1 && inn >= 9 && score[1] > score[0]) break; // 再見
      }
    }
    if (inn >= 9 && score[0] !== score[1]) break;
  }
  const apps = ups.flatMap((u) => [u.pitchers[0]!, ...u.batters].map((p) => p.id));
  const win = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : -1;
  if (win >= 0) stats.push(ups[win]!.pitchers[0]!.id);
  const hurt = apps.filter(() => r() < 0.006);
  return { away: score[0], home: score[1], ...(keep ? { bb: events } : {}), apps, stats, hurt, ...(win >= 0 && trailed[win] ? { comeback: true } : {}) };
}

export function lineupSc(side: Side, day: number): Player[] {
  const all = fit(side.players, day);
  const take = (pos: string, n: number) => best(all.filter((p) => p.pos === pos), n);
  const picked = [...take("門", 1), ...take("衛", 4), ...take("中", 4), ...take("鋒", 2)];
  return [...picked, ...best(all.filter((p) => !picked.includes(p)), 11 - picked.length)];
}

export function playSoccer(home: Side, away: Side, seed: number, day: number, keep: boolean): MatchOut {
  const r = rng(seed);
  const sides = [home, away];
  const xi = sides.map((s) => lineupSc(s, day));
  const power = xi.map((list, i) => {
    const avg = (pos: string[]) => {
      const l = list.filter((p) => pos.includes(p.pos));
      return (l.length ? l.reduce((n, p) => n + p.ovr, 0) / l.length : 30) + sides[i]!.boost - Math.max(0, 11 - list.length) * 4;
    };
    const st = sides[i]!.style;
    return { att: avg(["中", "鋒"]) + (st === "attack" ? 6 : st === "defend" ? -7 : st === "counter" ? 1 : 0), def: avg(["門", "衛"]) + (st === "defend" ? 7 : st === "attack" ? -5 : st === "counter" ? 2 : 0) };
  });
  const score: [number, number] = [0, 0];
  const events: ScEvent[] = [];
  const stats: number[] = [];
  const hurt: number[] = [];
  const trailed = [false, false];
  for (let min = 3; min <= 92; min += 3) {
    const share = power[0]!.att / (power[0]!.att + power[1]!.att);
    const side = (r() < share ? 0 : 1) as 0 | 1;
    const u = r();
    if (u < 0.34) {
      const edge = (power[side]!.att - power[1 - side]!.def) / 100;
      const shooters = xi[side]!.filter((p) => p.pos !== "門");
      const fw = shooters.filter((p) => p.pos === "鋒");
      const who = (r() < 0.55 && fw.length ? fw : shooters)[Math.floor(r() * (r() < 0.55 && fw.length ? fw : shooters).length)] ?? shooters[0]!;
      // 一場兩隊合計約 2.5 球
      const p = Math.max(0.07, 0.25 + edge * 0.8);
      const v = r();
      const res: ScEvent["res"] = v < p ? "進球" : v < p + 0.35 ? "撲救" : v < p + 0.4 ? "中柱" : "偏出";
      if (res === "進球") {
        score[side]++;
        stats.push(who.id);
        if (score[0] !== score[1]) trailed[score[0] > score[1] ? 1 : 0] = true;
      }
      if (keep) events.push({ min, side, res, who: who.name, score: [score[0], score[1]] });
    } else if (u > 0.97) {
      const p = xi[side]![Math.floor(r() * xi[side]!.length)]!;
      const injured = r() < 0.2;
      if (injured) hurt.push(p.id);
      if (keep) events.push({ min, side, res: injured ? "受傷" : "黃牌", who: p.name, score: [score[0], score[1]] });
    }
  }
  const win = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : -1;
  return { home: score[0], away: score[1], ...(keep ? { sc: events } : {}), apps: xi.flat().map((p) => p.id), stats, hurt, ...(win >= 0 && trailed[win] ? { comeback: true } : {}) };
}
