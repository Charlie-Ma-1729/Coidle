// 賽馬的伺服器服務：賽程時間換算、出馬表、下注、截止後公開賽果種子、派彩。玩家錢包進出。
import { createHash, randomBytes } from "node:crypto";
import {
  BET_LIMIT,
  BET_TYPES,
  CONFIRM_SECONDS,
  type KeibaBirth,
  CUTOFF_SECONDS,
  GAME_UTC_OFFSET_HOURS,
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  betKey,
  comboProb,
  dayOfTick,
  isWinner,
  oddsOf,
  publicRunner,
  raceById,
  racesOn,
  timeline,
  winProbs,
  type BetType,
  type KeibaBetView,
  type KeibaBoard,
  type RaceMeta,
  type RaceSummary,
  type RaceView,
  type RatedRunner,
  type Venue,
  SYSTEM_VENUES,
  PREFS,
  prefQuota,
  WIN5_LEGS,
  WIN5_RATE,
  win5Odds,
  win5Races,
  isHostDay,
  prefVenueCap,
} from "@coidle/shared";
import type { KeibaBetRow, KeibaRunRow, Repo } from "../db/repo";
import { KeibaHorses } from "./keibaHorses";

export class KeibaError extends Error {}

export interface KeibaHost {
  now(): number;
  /** 遊戲日 day 的 00:00 對應的伺服器真實時間 */
  realMsAtTick(tick: number): number;
  serverTick(): number;
  /** 玩家賽馬事業的場（已蓋跑道的） */
  playerVenues(): Venue[];
  /** 今天有開賽的玩家場（同府縣商場來客增加） */
  raceDay(venues: Venue[], day: number): void;
  /** 進國庫的款項 */
  treasury(amount: number, day: number): void;
  /** 地方賽馬的收益歸所在府縣 */
  prefecture(pref: string, amount: number, day: number): void;
}

/** 1 遊戲分鐘＝10 真實秒 */
const MS_PER_GAME_MINUTE = (60_000 * 10) / 60;

export class KeibaService {
  private readonly horses: KeibaHorses;
  constructor(
    private readonly repo: Repo,
    private readonly host: KeibaHost,
  ) {
    this.horses = new KeibaHorses(repo, (race, list) => this.settleRun(race, list));
  }

  private today(): number {
    return dayOfTick(this.host.serverTick());
  }

  /** 戰績要等比賽確定才寫，不能提早洩漏 */
  private settleRun(race: KeibaRunRow, list: RatedRunner[]): { order: number[]; finish: number[] } | null {
    const startTick = race.day * TICKS_PER_DAY - GAME_UTC_OFFSET_HOURS * TICKS_PER_HOUR;
    const postMs = this.host.realMsAtTick(startTick) + race.minute * MS_PER_GAME_MINUTE;
    if (this.host.now() < postMs) return null;
    const tl = timeline(list, race.distance, race.surface as RaceMeta["surface"], race.going, this.resultSeed(race.race_id));
    return this.host.now() < postMs + (tl.duration + CONFIRM_SECONDS) * 1000 ? null : tl;
  }

  /** 玩家牧場生的馬登記進名冊，之後和其他馬一樣編班出賽 */
  addBred(births: KeibaBirth[]): void {
    this.ready();
    for (const b of births) this.horses.addBred(b.stallion, b.dam, b.quality, this.today());
  }

  /** 開始用名冊（補過去的比賽、編未來幾天的出馬表） */
  private ready(): void {
    this.horses.advance(this.today(), this.host.playerVenues());
  }

  searchHorses(q: string) {
    this.ready();
    return this.horses.search(q, this.today());
  }

  horse(id: number) {
    this.ready();
    const h = this.horses.profile(id, this.today());
    if (!h) throw new KeibaError("沒有這匹馬");
    return h;
  }

  private salt(): string {
    let s = this.repo.getMeta("keiba_salt");
    if (!s) this.repo.setMeta("keiba_salt", (s = randomBytes(24).toString("hex")));
    return s;
  }

  /** 賽果種子：沒有伺服器的鹽就算不出來，截止前不會離開伺服器 */
  private resultSeed(raceId: string): number {
    return createHash("sha256").update(`${this.salt()}:${raceId}`).digest().readUInt32BE(0);
  }

  private summary(r: RaceMeta): RaceSummary {
    const startTick = r.day * TICKS_PER_DAY - GAME_UTC_OFFSET_HOURS * TICKS_PER_HOUR;
    return { ...r, postMs: Math.round(this.host.realMsAtTick(startTick) + r.minute * MS_PER_GAME_MINUTE) };
  }

  private race(id: string): RaceSummary {
    const r = raceById(id, this.host.playerVenues());
    const today = dayOfTick(this.host.serverTick());
    if (!r || r.day < today - 3 || r.day > today + 7) throw new KeibaError("沒有這場比賽");
    return this.summary(r);
  }

  private replayOf(race: RaceSummary): { rated: RatedRunner[]; seed: number } {
    return { rated: this.horses.field(race), seed: this.resultSeed(race.id) };
  }

  private result(race: RaceSummary) {
    const { rated, seed } = this.replayOf(race);
    return { rated, tl: timeline(rated, race.distance, race.surface, race.going, seed) };
  }

  private odds(race: RaceSummary, type: BetType, combo: number[], extra = 0): number {
    const list = this.horses.field(race);
    const probs = winProbs(list);
    const bets = this.repo.keibaBetsOfRace(race.id).filter((b) => b.type === type);
    const key = betKey(type, combo);
    const pool = bets.reduce((a, b) => a + b.stake, 0) + extra;
    const on = bets.filter((b) => b.combo === key).reduce((a, b) => a + b.stake, 0) + extra;
    return oddsOf(type, comboProb(type, combo, probs, (no) => list[no - 1]!.waku), pool, on, race.runners);
  }

  private betViews(rows: KeibaBetRow[]): KeibaBetView[] {
    const extra = this.host.playerVenues();
    return rows.map((b) => {
      const r = raceById(b.race_id, extra);
      const w = /^W(\d+)$/.exec(b.race_id);
      return {
        id: b.id,
        raceId: b.race_id,
        label: r ? `${r.venue.name} ${r.no}R ${r.name}` : w ? `WIN5（${new Date(Number(w[1]) * 86_400_000).toISOString().slice(5, 10).replace("-", "/")}）` : b.race_id,
        type: b.type as BetType,
        combo: b.combo.split("-").map(Number),
        stake: b.stake,
        status: b.status as KeibaBetView["status"],
        payout: b.payout,
      };
    });
  }

  /** 各府縣目前幾座場、用掉幾天（含系統的地方賽馬場） */
  prefs(): Record<string, { venues: number; cap: number; days: number; quota: number }> {
    const out = Object.fromEntries(PREFS.map((p) => [p, { venues: 0, cap: prefVenueCap(p), days: 0, quota: prefQuota(p) }]));
    for (const v of SYSTEM_VENUES) if (v.kind === "local") out[v.pref]!.venues++;
    for (const v of this.host.playerVenues()) {
      out[v.pref]!.venues++;
      out[v.pref]!.days += v.hostDays ?? 0;
    }
    return out;
  }

  /** 申請用地前的全服檢查（座數、日數、場名） */
  siteError(pref: string, name: string, days: number): string | null {
    const use = this.prefs()[pref];
    if (!use) return "請選都道府縣";
    if (use.venues >= use.cap) return `${pref}的地方賽馬場已經滿了`;
    if (days > use.quota - use.days) return `${pref}今年只剩 ${use.quota - use.days} 天開賽額度`;
    const full = `${name.replace(/(競|賽)馬場$/, "")}賽馬場`;
    if ([...SYSTEM_VENUES, ...this.host.playerVenues()].some((v) => v.name === full)) return "這個場名已經有人用了";
    return null;
  }

  board(userId: number): KeibaBoard {
    this.ready();
    this.tick();
    const today = dayOfTick(this.host.serverTick());
    const now = this.host.now();
    const extra = this.host.playerVenues();
    const races = [today, today + 1, today + 2, today + 3, today + 4, today + 5, today + 6]
      .flatMap((d) => racesOn(d, extra))
      .map((r) => this.summary(r))
      .sort((a, b) => a.postMs - b.postMs);
    return { nowMs: now, wallet: this.repo.walletOf(userId), races, bets: this.betViews(this.repo.keibaBetsOfUser(userId, 60)), win5: this.nextWin5() };
  }

  view(userId: number, raceId: string): RaceView {
    this.ready();
    this.tick();
    const race = this.race(raceId);
    const list = this.horses.field(race);
    const now = this.host.now();
    const closed = now >= race.postMs - CUTOFF_SECONDS * 1000;
    let result: RaceView["result"] = null;
    let replay: RaceView["replay"] = null;
    if (closed) {
      replay = this.replayOf(race);
      const { rated, tl } = this.result(race);
      if (now >= race.postMs + (tl.duration + CONFIRM_SECONDS) * 1000) {
        const [a, b, c] = tl.order as [number, number, number];
        const waku = (no: number) => rated[no - 1]!.waku;
        const wins: [BetType, number[]][] = [
          ["win", [a]], ["place", [a]], ["place", [b]], ["place", [c]], ["bracket", [waku(a), waku(b)]], ["quinella", [a, b]],
          ["wide", [a, b]], ["wide", [a, c]], ["wide", [b, c]], ["exacta", [a, b]], ["trio", [a, b, c]], ["trifecta", [a, b, c]],
        ];
        result = { order: tl.order, times: tl.order.map((no) => tl.finish[no - 1]!), payouts: wins.map(([type, combo]) => ({ type, combo, odds: this.odds(race, type, combo) })) };
      }
    }
    return {
      nowMs: now,
      wallet: this.repo.walletOf(userId),
      race,
      runners: list.map(publicRunner),
      winOdds: list.map((r) => this.odds(race, "win", [r.no])),
      placeOdds: list.map((r) => this.odds(race, "place", [r.no])),
      replay,
      result,
      bets: this.betViews(this.repo.keibaBetsOfUser(userId, 200).filter((b) => b.race_id === raceId)),
      sales: this.sales(raceId),
    };
  }

  private sales(raceId: string): RaceView["sales"] {
    const by = new Map<BetType, number>();
    for (const b of this.repo.keibaBetsOfRace(raceId)) by.set(b.type as BetType, (by.get(b.type as BetType) ?? 0) + b.stake);
    const byType = [...by].map(([type, stake]) => ({ type, stake })).sort((a, b) => b.stake - a.stake);
    return { total: byType.reduce((a, b) => a + b.stake, 0), byType };
  }

  quote(raceId: string, type: BetType, combos: number[][]): number[] {
    const race = this.race(raceId);
    this.check(race, type, combos);
    return combos.map((c) => this.odds(race, type, c));
  }

  private check(race: RaceSummary, type: BetType, combos: number[][]): void {
    const def = BET_TYPES[type];
    if (!def) throw new KeibaError("沒有這種券");
    if (!Array.isArray(combos) || combos.length === 0 || combos.length > BET_LIMIT.maxCombos) throw new KeibaError("組合數不正確");
    const max = type === "bracket" ? 8 : race.runners;
    const seen = new Set<string>();
    for (const c of combos) {
      if (!Array.isArray(c) || c.length !== def.picks || c.some((n) => !Number.isInteger(n) || n < 1 || n > max)) throw new KeibaError("號碼不正確");
      if (type !== "bracket" && new Set(c).size !== c.length) throw new KeibaError("號碼重複");
      const key = betKey(type, c);
      if (seen.has(key)) throw new KeibaError("組合重複");
      seen.add(key);
    }
  }

  bet(userId: number, raceId: string, type: BetType, combos: number[][], stake: number): void {
    const race = this.race(raceId);
    this.check(race, type, combos);
    const now = this.host.now();
    if (now >= race.postMs - CUTOFF_SECONDS * 1000) throw new KeibaError("這場已經截止");
    if (!Number.isInteger(stake) || stake < BET_LIMIT.unit || stake % BET_LIMIT.unit !== 0) throw new KeibaError(`每組以 ${BET_LIMIT.unit} 為單位`);
    const total = stake * combos.length;
    const mine = this.repo.keibaBetsOfUser(userId, 5000);
    if (mine.filter((b) => b.race_id === raceId).reduce((a, b) => a + b.stake, 0) + total > BET_LIMIT.perRace) throw new KeibaError("超過單場投注上限");
    if (mine.filter((b) => b.placed_at > now - 4 * 3_600_000).reduce((a, b) => a + b.stake, 0) + total > BET_LIMIT.perDay) throw new KeibaError("超過每日投注上限");
    if (this.repo.walletOf(userId) < total) throw new KeibaError("錢包現金不足");
    this.repo.addCash(userId, -total, { kind: "keiba_bet", note: `${race.venue.name} ${race.no}R ${BET_TYPES[type].label}`, at: now });
    for (const c of combos) this.repo.addKeibaBet(userId, raceId, type, betKey(type, c), stake, now);
  }

  private nextWin5(): KeibaBoard["win5"] {
    const today = dayOfTick(this.host.serverTick());
    for (let day = today; day < today + 7; day++) {
      const legs = win5Races(day).map((r) => this.summary(r));
      if (!legs.length) continue;
      const closesMs = legs[0]!.postMs - CUTOFF_SECONDS * 1000;
      if (this.host.now() < closesMs) return { day, closesMs, carry: this.win5Carry(), legs: legs.map((r) => ({ id: r.id, label: `${r.venue.name} ${r.no}R`, runners: r.runners })) };
    }
    return null;
  }

  private win5Carry(): number {
    return Number(this.repo.getMeta("keiba_win5_carry") ?? 0);
  }

  /** picks＝五場各自選的馬號；組合是全部展開 */
  betWin5(userId: number, day: number, picks: number[][], stake: number): void {
    const open = this.nextWin5();
    if (!open || open.day !== day) throw new KeibaError("這一期已經截止");
    if (!Array.isArray(picks) || picks.length !== WIN5_LEGS || picks.some((p, i) => !Array.isArray(p) || p.length === 0 || new Set(p).size !== p.length || p.some((n) => !Number.isInteger(n) || n < 1 || n > open.legs[i]!.runners))) throw new KeibaError("五場都要選馬");
    if (picks.reduce((a, p) => a * p.length, 1) > BET_LIMIT.maxCombos) throw new KeibaError("組合數太多");
    if (!Number.isInteger(stake) || stake < BET_LIMIT.unit || stake % BET_LIMIT.unit !== 0) throw new KeibaError(`每組以 ${BET_LIMIT.unit} 為單位`);
    const combos = picks.reduce<number[][]>((acc, p) => acc.flatMap((c) => p.map((n) => [...c, n])), [[]]);
    const total = stake * combos.length;
    const now = this.host.now();
    const mine = this.repo.keibaBetsOfUser(userId, 5000);
    if (mine.filter((b) => b.race_id === `W${day}`).reduce((a, b) => a + b.stake, 0) + total > BET_LIMIT.perRace) throw new KeibaError("超過單場投注上限");
    if (mine.filter((b) => b.placed_at > now - 4 * 3_600_000).reduce((a, b) => a + b.stake, 0) + total > BET_LIMIT.perDay) throw new KeibaError("超過每日投注上限");
    if (this.repo.walletOf(userId) < total) throw new KeibaError("錢包現金不足");
    this.repo.addCash(userId, -total, { kind: "keiba_bet", note: "WIN5", at: now });
    for (const c of combos) this.repo.addKeibaBet(userId, `W${day}`, "win5", c.join("-"), stake, now);
  }

  private settleWin5(id: string, day: number): void {
    const now = this.host.now();
    const legs = win5Races(Number(id.slice(1))).map((r) => this.summary(r));
    if (!legs.length) return;
    const last = legs[legs.length - 1]!;
    if (now < last.postMs || now < last.postMs + (this.result(last).tl.duration + CONFIRM_SECONDS) * 1000) return;
    const winners = legs.map((r) => this.result(r).tl.order[0]!);
    const probs = legs.map((r) => winProbs(this.horses.field(r)));
    const bets = this.repo.keibaBetsOfRace(id).filter((b) => b.status === "open");
    const pool = bets.reduce((a, b) => a + b.stake, 0);
    if (pool > 0) this.host.treasury(Math.round(pool * 0.1), day);
    const hit = winners.join("-");
    const on = bets.filter((b) => b.combo === hit).reduce((a, b) => a + b.stake, 0);
    const odds = win5Odds(winners.reduce((a, no, i) => a * probs[i]![no - 1]!, 1), pool, on);
    const carry = this.win5Carry();
    // 沒人中：這期該返還的部分累積到下一期
    this.repo.setMeta("keiba_win5_carry", String(on > 0 ? 0 : carry + Math.round(pool * WIN5_RATE)));
    for (const b of bets) {
      const payout = b.combo === hit ? Math.floor(b.stake * odds + (carry * b.stake) / on) : 0;
      this.repo.settleKeibaBet(b.id, payout ? "won" : "lost", payout);
      if (payout > 0) this.repo.addCash(b.user_id, payout, { kind: "keiba_payout", note: "WIN5", at: now });
    }
  }

  /** 確定的場次結算派彩（賠率用截止時的彩池） */
  private marked = -1;
  tick(): void {
    const now = this.host.now();
    const day = dayOfTick(this.host.serverTick());
    if (this.horses.started) this.horses.advance(day, this.host.playerVenues());
    if (this.marked !== day) {
      this.marked = day;
      const open = this.host.playerVenues().filter((v) => isHostDay(v.hostDays ?? 0, day));
      if (open.length) this.host.raceDay(open, day);
    }
    for (const raceId of this.repo.keibaOpenRaces()) {
      if (raceId.startsWith("W")) {
        this.settleWin5(raceId, day);
        continue;
      }
      const meta = raceById(raceId, this.host.playerVenues());
      if (!meta) continue;
      const race = this.summary(meta);
      if (now < race.postMs) continue;
      const { rated, tl } = this.result(race);
      if (now < race.postMs + (tl.duration + CONFIRM_SECONDS) * 1000) continue;
      const bets = this.repo.keibaBetsOfRace(raceId).filter((b) => b.status === "open");
      // 中央賽馬的國庫納付：銷售額（扣掉返還）的一成
      const sales = bets.reduce((a, b) => a + b.stake, 0);
      // 賠率要在改任何一張之前算好
      const paid = bets.map((b) => {
        const combo = b.combo.split("-").map(Number);
        const won = isWinner(b.type as BetType, combo, tl.order, (no) => rated[no - 1]!.waku);
        return { b, won, payout: won ? Math.floor(b.stake * this.odds(race, b.type as BetType, combo)) : 0 };
      });
      const rest = sales - paid.reduce((a, p) => a + p.payout, 0);
      if (sales > 0) {
        // 中央：銷售額一成＋剩餘金一半進國庫；地方收益歸府縣
        if (meta.venue.kind === "central") this.host.treasury(Math.round(sales * 0.1 + Math.max(0, rest - sales * 0.1) * 0.5), day);
        else if (rest > 0) this.host.prefecture(meta.venue.pref, Math.round(rest), day);
      }
      for (const { b, won, payout } of paid) {
        this.repo.settleKeibaBet(b.id, won ? "won" : "lost", payout);
        if (payout > 0) this.repo.addCash(b.user_id, payout, { kind: "keiba_payout", note: `${race.venue.name} ${race.no}R`, at: now });
      }
    }
  }
}
