// 馬匹名冊：替每一場編出馬表（編好就固定）、比賽確定後寫進戰績、查一匹馬的資料。
import {
  JOCKEYS,
  MAX_AGE,
  STALLIONS,
  REST_DAYS,
  eligible,
  horseName,
  makeHorse,
  racesOn,
  rnd01,
  strHash,
  type Horse,
  type HorseBase,
  type HorseProfile,
  type HorseSummary,
  type RaceMeta,
  type RatedRunner,
  type Venue,
} from "@coidle/shared";
import type { KeibaHorseRow, KeibaRunRow, Repo } from "../db/repo";

/** 第一次啟用時往回補幾個遊戲日的比賽，馬才有戰績 */
export const BACKFILL_DAYS = 120;
/** 出馬表先編幾天 */
const AHEAD_DAYS = 6;
const DRAWN = "keiba_drawn";

const yearOf = (day: number): number => new Date(day * 86_400_000).getUTCFullYear();
const record = (h: KeibaHorseRow): [number, number, number, number] => [h.runs, h.wins, h.seconds, h.thirds];

export class KeibaHorses {
  constructor(
    private readonly repo: Repo,
    /** 這場是否已經確定；確定了回傳名次表（依馬號索引的名次與秒數），還沒回傳 null */
    private readonly settle: (race: KeibaRunRow, list: RatedRunner[]) => { order: number[]; finish: number[] } | null,
  ) {}

  /** 名冊啟用過了嗎（沒有人看過賽馬就不用建） */
  get started(): boolean {
    return this.repo.getMeta(DRAWN) !== null;
  }

  /** 把出馬表編到 today 之後幾天，並把跑完的寫進戰績 */
  advance(today: number, extra: Venue[]): void {
    const last = Number(this.repo.getMeta(DRAWN) ?? today - BACKFILL_DAYS - 1);
    const until = today + AHEAD_DAYS;
    if (last < until) {
      this.repo.keibaTx(() => {
        for (let day = Math.max(last + 1, today - BACKFILL_DAYS); day <= until; day++) {
          // 過去的場不含玩家的場（那時可能還沒蓋）
          for (const race of racesOn(day, day < today ? [] : extra)) this.draw(race);
          if (day < today) this.finish(day);
        }
        this.repo.setMeta(DRAWN, String(until));
      });
    }
    this.finish(today);
  }

  private finish(day: number): void {
    const races = new Map<string, KeibaRunRow[]>();
    for (const r of this.repo.keibaPending(day)) races.set(r.race_id, [...(races.get(r.race_id) ?? []), r]);
    for (const rows of races.values()) {
      const done = this.settle(rows[0]!, rows.map((r) => JSON.parse(r.entry) as RatedRunner));
      if (!done) continue;
      done.order.forEach((no, i) => this.repo.finishKeibaRun(rows[0]!.race_id, no, rows[no - 1]!.horse_id, i + 1, done.finish[no - 1]!));
    }
  }

  /** 這場的出馬表；沒編過就現在編 */
  field(race: RaceMeta): RatedRunner[] {
    let rows = this.repo.keibaEntries(race.id);
    if (!rows.length) {
      this.repo.keibaTx(() => this.draw(race));
      rows = this.repo.keibaEntries(race.id);
    }
    return rows.map((r) => {
      const entry = JSON.parse(r.entry) as RatedRunner;
      const h = this.repo.keibaHorse(r.horse_id)!;
      const past = this.repo.keibaRunsOf(r.horse_id, r.day, r.minute, 99);
      const place = (n: number) => past.filter((p) => p.finish === n).length;
      return { ...entry, form: past.slice(0, 3).map((p) => p.finish!), record: [past.length, place(1), place(2), place(3)], trainer: h.trainer, sire: h.sire, dam: h.dam, damsire: h.damsire };
    });
  }

  /** 自產馬：2 歲、未出走，父母照牧場的紀錄，能力＝出生時的素質 */
  addBred(stallion: string, dam: string, quality: number, today: number): void {
    const id = this.repo.keibaNextHorseId();
    let name = horseName(id, 0);
    for (let n = 1; this.repo.keibaHasName(name); n++) name = n < 40 ? horseName(id, n) : `${horseName(id, n % 40)}${n}`;
    const horse = makeHorse(id, "local", yearOf(today), name, true);
    this.repo.addKeibaHorse({ ...horse, sire: STALLIONS.find((s) => s.id === stallion)?.name ?? horse.sire, dam, ability: quality });
  }

  private draw(race: RaceMeta): void {
    if (this.repo.keibaEntries(race.id).length) return;
    const seed = strHash(race.id);
    const base: HorseBase = race.venue.kind;
    const year = yearOf(race.day);
    const debut = race.grade === "新馬";
    const pool = this.repo.keibaPool(base, race.day, REST_DAYS, year - MAX_AGE, year - 2).sort((a, b) => strHash(`${race.id}:${a.id}`) - strHash(`${race.id}:${b.id}`));
    let field = pool.filter((h) => eligible(race.grade, race.name, h.runs, h.wins)).slice(0, race.runners);
    // 同班的不夠：跑過的馬裡挑勝場最接近的補
    if (!debut && field.length < race.runners) {
      const want = race.grade === "未勝利" ? 0 : 2;
      const rest = pool.filter((h) => h.runs > 0 && !field.includes(h)).sort((a, b) => Math.abs(a.wins - want) - Math.abs(b.wins - want));
      field = [...field, ...rest.slice(0, race.runners - field.length)];
    }
    while (field.length < race.runners) field.push(this.create(base, year, debut));

    const jockeys = [...JOCKEYS].sort((a, b) => strHash(`${seed}:${a}`) - strHash(`${seed}:${b}`));
    const order = field.sort((a, b) => strHash(`no:${race.id}:${a.id}`) - strHash(`no:${race.id}:${b.id}`));
    const count = order.length;
    const singles = 8 - Math.max(0, count - 8);
    const list: RatedRunner[] = order.map((h, i) => {
      const no = i + 1;
      const k = strHash(`${race.id}:${h.id}`);
      const weight = (h.last_weight || h.weight) + (h.last_weight ? Math.floor(rnd01(k, 1) * 17) - 8 : 0);
      return {
        no,
        waku: count <= 8 || no <= singles ? no : singles + Math.ceil((no - singles) / 2),
        horse: h.id,
        name: h.name,
        jockey: jockeys[i % jockeys.length]!,
        sexAge: `${h.sex}${year - h.born}`,
        load: (h.sex === "牝" ? 55 : 57) - (year - h.born <= 2 ? 1 : 0),
        weight,
        weightDiff: h.last_weight ? weight - h.last_weight : 0,
        style: h.style as Horse["style"],
        coat: h.coat,
        form: [],
        mark: "",
        ability: h.ability,
      };
    });
    const guess = (r: RatedRunner) => r.ability + rnd01(seed, 500 + r.no) * 0.25;
    const byGuess = [...list].sort((a, b) => guess(b) - guess(a));
    (["◎", "○", "▲", "△", "△"] as const).forEach((m, i) => byGuess[i] && (byGuess[i]!.mark = m));
    for (const r of list) {
      this.repo.addKeibaRun(
        { race_id: race.id, no: r.no, horse_id: r.horse!, day: race.day, minute: race.minute, venue: race.venue.name, race_no: race.no, name: race.name, grade: race.grade, distance: race.distance, surface: race.surface, going: race.going, runners: race.runners, entry: JSON.stringify(r) },
        r.weight,
      );
    }
  }

  private create(base: HorseBase, year: number, debut: boolean): KeibaHorseRow {
    const id = this.repo.keibaNextHorseId();
    let name = horseName(id, 0);
    for (let n = 1; this.repo.keibaHasName(name); n++) name = n < 40 ? horseName(id, n) : `${horseName(id, n % 40)}${n}`;
    this.repo.addKeibaHorse(makeHorse(id, base, year, name, debut));
    return this.repo.keibaHorse(id)!;
  }

  private summary(h: KeibaHorseRow, today: number): HorseSummary {
    return { id: h.id, name: h.name, sexAge: `${h.sex}${yearOf(today) - h.born}`, base: h.base as HorseBase, trainer: h.trainer, record: record(h) };
  }

  search(q: string, today: number): HorseSummary[] {
    return this.repo.keibaSearch(q, 60).map((h) => this.summary(h, today));
  }

  profile(id: number, today: number): HorseProfile | null {
    const h = this.repo.keibaHorse(id);
    if (!h) return null;
    return {
      ...this.summary(h, today),
      coat: h.coat,
      sire: h.sire,
      dam: h.dam,
      damsire: h.damsire,
      runs: this.repo.keibaRunsOf(id, today + AHEAD_DAYS + 1, 0, 40).map((r) => {
        const e = JSON.parse(r.entry) as RatedRunner;
        return { raceId: r.race_id, day: r.day, venue: r.venue, no: r.race_no, name: r.name, grade: r.grade, distance: r.distance, surface: r.surface as "turf" | "dirt", going: r.going, jockey: e.jockey, weight: e.weight, runners: r.runners, finish: r.finish!, time: r.time! };
      }),
    };
  }
}
