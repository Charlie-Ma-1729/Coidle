// 職業運動聯賽服務：全伺服器一個聯賽世界，照伺服器遊戲時鐘推進；收支送進各事業，奪冠與主場帶動商場客流。
import { leagueGroups } from "../../../shared/src/game/sports/world";
import type { SportsRoster, SportsStandings } from "../../../shared/src/game/sports/view";
import { BB_LEAGUE_NAME, PREFS_SPORT, SC_TIER_NAME, SPORT_RULE, SPORTS, baseKind, cleanGroupName, dayOfTick, instanceKeys, yenText, type MallState, type MarketNewsItem, type Sport, airHours, type SportsAirList, type SportsAirMatch, type SportsPlayerView, type SportsView } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { addLog } from "../sim/state";
import { walletOf } from "../sim/wallet";
import { perkMall, perkPower, perkVenture, PERK_KINDS, type ClubPerks } from "../../../shared/src/game/sports/perks";
import { namingAnnual, rentPerGame, salaryPremium } from "../../../shared/src/game/sports/extras";
import { ownBrands } from "@coidle/shared";
import type { SportsBox } from "../sim/deep/sports";
import { act, advance, bbPriceOf, claimClub, ensureManagers, restock, clubByOwner, clubOf, clubStrength, createClub, inBbWindow, initWorld, mediaPerDay, releaseFee, signFee, table, transferValue, upkeepPerDay, wagesPerDay, capacityOf, licenceBlock, rainy, topMatches, type Club, type Effect, type SportsAction, type SportsWorld } from "../../../shared/src/game/sports/world";
import { ageOf, profileOf, type Player } from "../../../shared/src/game/sports/players";
import { MEI, SEI } from "../../../shared/src/game/sports/data";

import { publicWorld, snapshot, veilFor, type StoredWorld, type Veil } from "./sportsVeil";

export interface SportsHost {
  day: () => number;
  read: (mall: number) => MallState | null;
  mutate: (mall: number, fn: (s: MallState) => void) => void;
  mallIds: () => number[];
  /** 本機測試服：不擋商場等級與收購時期 */
  relaxed: boolean;
  /** 商場所在的都道府縣 */
  prefOf: (s: MallState) => string | undefined;
  now: () => number;
  /** 遊戲日 day 的 hour 點是現實的哪一刻 */
  gameAt: (day: number, hour: number) => number;
}
export interface Prepared {
  error?: string;
  cost?: number;
  commit?: () => void;
}
type Ventures = Record<string, { cash?: number; deep?: Record<string, unknown> }>;

export class SportsService {
  private cache: StoredWorld | null = null;
  private gave = false;
  constructor(
    private readonly repo: Repo,
    private readonly host: SportsHost,
  ) {}

  world(): StoredWorld {
    if (this.cache) return this.cache;
    const raw = this.repo.sportsWorld();
    this.cache = raw ? (JSON.parse(raw) as StoredWorld) : initWorld(Math.floor(Math.random() * 2 ** 31), this.host.day());
    // 舊存檔補監督市場與自由球員
    const before = this.cache.nextId;
    const bare = !this.cache.managers;
    ensureManagers(this.cache);
    this.syncProspects(this.cache);
    restock(this.cache);
    if (!raw || bare || this.cache.nextId !== before) this.save();
    return this.cache;
  }
  private save(): void {
    this.repo.setSportsWorld(JSON.stringify(this.cache));
  }

  /** 播完的球隊公開結果、入帳（force：換日了，不等） */
  private reveal(w: StoredWorld, force = false): boolean {
    let done = false;
    for (const [sport, v] of Object.entries(w.veil ?? {}) as [Sport, Veil][]) {
      const over = Object.entries(v.clubs)
        .filter(([, c]) => force || this.host.now() >= this.host.gameAt(v.day, c.end))
        .map(([id]) => Number(id));
      if (!over.length) continue;
      for (const id of over) delete v.clubs[id];
      this.deliver(v.held.filter((e) => over.includes(e.club)));
      v.held = v.held.filter((e) => !over.includes(e.club));
      if (!Object.keys(v.clubs).length) delete w.veil![sport];
      done = true;
    }
    return done;
  }

  /** 推進到今天並入帳 */
  tick(): void {
    const w = this.world();
    const day = this.host.day();
    const revealed = this.reveal(w, day > w.day);
    if (revealed) this.save();
    if (day <= w.day) {
      // 伺服器剛啟動：加成先發一次，不必等到隔天
      if (!this.gave || revealed) this.givePerks(w, day);
      return;
    }
    for (const c of w.clubs) {
      if (!c.owner) continue;
      const s = this.host.read(c.owner.mall);
      const have = s?.ventures as Ventures | undefined;
      // 事業收掉了：球隊交回聯盟
      if (s && !have?.[c.owner.vkey]) {
        delete c.owner;
        continue;
      }
      const kinds = new Set(Object.keys(have ?? {}).map(baseKind));
      c.syn = { rail: kinds.has("rail"), food: kinds.has("food"), ads: kinds.has("ads"), hotel: kinds.has("hotel"), talent: kinds.has("talent"), tech: kinds.has("tech") };
    }
    this.syncProspects(w);
    w.unlisted = w.clubs.filter((c) => c.owner && this.repo.isSandbox(c.owner.mall)).map((c) => c.id);
    // 中間補算的日子直接公開，只有今天的要等播完
    if (day - w.day > 1) this.deliver(advance(w, day - 1));
    const before = { baseball: snapshot(w, "baseball"), soccer: snapshot(w, "soccer") };
    const fx = advance(w, day);
    const now: Effect[] = [];
    for (const sport of SPORTS as Sport[]) {
      const mine = fx.filter((e) => clubOf(w, e.club)?.sport === sport);
      const veil = veilFor(w, sport, before[sport], []);
      if (!veil) {
        now.push(...mine);
        continue;
      }
      // 今天沒比賽的球隊照常入帳；有比賽的錢與訊息等播完，主場人潮當天就有
      veil.held = mine.filter((e) => veil.clubs[e.club]);
      now.push(...mine.filter((e) => !veil.clubs[e.club]), ...veil.held.filter((e) => e.homeGame).map((e) => ({ club: e.club, rev: 0, cost: 0, homeGame: true })));
      (w.veil ??= {})[sport] = veil;
    }
    // 伺服器停了一陣子：已經過了時間的直接公開
    this.reveal(w);
    this.save();
    this.deliver(now);
    this.givePerks(publicWorld(w), day);
  }

  /** 球隊的名氣分給集團（每天更新，三天沒更新就失效） */
  private givePerks(w: SportsWorld, day: number): void {
    this.gave = true;
    for (const c of w.clubs) {
      if (!c.owner) continue;
      this.host.mutate(c.owner.mall, (s) => {
        const prev = s.sportsPerks?.[c.sport];
        s.sportsPerks = { ...s.sportsPerks, [c.sport]: { until: day + 3, power: perkPower(c.sport, c.tier, c.fame), name: c.name, gain: prev?.gain ?? 0 } };
      });
    }
  }

  /** 把還沒出道的 AI 新人放進聯賽；下架的若已在隊上就換回普通名字 */
  private syncProspects(w: SportsWorld): void {
    const rows = this.repo.sportsNewcomers();
    const used = new Set(w.usedProspects ?? []);
    w.prospects = rows.filter((r) => !r.hidden && !used.has(r.id)).map((r) => ({ id: r.id, ...(JSON.parse(r.data) as { sport: Sport; name: string; persona: string }) }));
    const gone = new Set(rows.filter((r) => r.hidden).map((r) => r.id));
    if (!gone.size) return;
    for (const p of [...w.clubs.flatMap((c) => [...c.roster, ...(c.youth ?? [])]), ...w.free, ...w.draft])
      if (p.prospect && gone.has(p.prospect)) {
        p.name = `${SEI[p.id % SEI.length]} ${MEI[(p.id * 7) % MEI.length]}`;
        delete p.persona;
        delete p.prospect;
      }
  }

  private deliver(fx: Effect[]): void {
    const w = this.world();
    const byMall = new Map<number, Effect[]>();
    for (const e of fx) {
      const o = clubOf(w, e.club)?.owner;
      if (o) byMall.set(o.mall, [...(byMall.get(o.mall) ?? []), e]);
    }
    const day = this.host.day();
    for (const [mall, list] of byMall) {
      this.host.mutate(mall, (s) => {
        for (const e of list) {
          const c = clubOf(w, e.club)!;
          const v = (s.ventures as Ventures | undefined)?.[c.owner!.vkey];
          if (!v) continue;
          const box = ((v.deep ??= {})[c.sport] ??= {}) as SportsBox;
          box.inbox = { rev: (box.inbox?.rev ?? 0) + e.rev, cost: (box.inbox?.cost ?? 0) + e.cost };
          if (e.log) addLog(s, "info", e.log);
          if (e.homeGame) s.sportsDay = day;
          if (e.streak) s.sportsSale = { until: day + 2, club: c.name };
          // 上市集團：奪冠利多、醜聞利空（反映在公司估值上 30 天）
          if (e.champion) s.sportsStock = { until: day + 30, mult: 1.06 };
          if (e.scandal) s.sportsStock = { until: day + 14, mult: 0.96 };
        }
      });
    }
    // 日本一決定戰、盃賽決賽：兩隊本據地的商場當天人潮增加
    const big = new Set(w.eventPrefs ?? []);
    if (big.size)
      for (const id of this.host.mallIds()) {
        const s = this.host.read(id);
        if (s && big.has(this.host.prefOf(s) ?? "")) this.host.mutate(id, (m) => void (m.sportsDay = day));
      }
    // 奪冠：本據地縣內的商場（含母公司）辦優勝特賣
    const champs = fx.filter((e) => e.champion).map((e) => clubOf(w, e.club)!);
    if (!champs.length) return;
    for (const id of this.host.mallIds()) {
      const s = this.host.read(id);
      if (!s) continue;
      const hit = champs.find((c) => c.owner?.mall === id || c.pref === this.host.prefOf(s));
      if (!hit) continue;
      this.host.mutate(id, (m) => {
        m.sportsSale = { until: day + 3, club: hit.name };
        addLog(m, "info", `🎉 ${hit.name}奪冠！商場舉辦優勝特賣 3 天，客人變多。`);
      });
    }
  }

  /** 收購、創立的條件（畫面與指令共用） */
  private joinBlock(sport: Sport, s: MallState, vkey: string | null): string | null {
    if (!vkey) return "要先開辦這個事業";
    if (this.host.relaxed) return null;
    if (s.level < SPORT_RULE.level[sport]) return `商場要達到 Lv.${SPORT_RULE.level[sport]}`;
    if (sport === "baseball") {
      const others = Object.keys((s.ventures ?? {}) as Ventures).filter((k) => !(SPORTS as string[]).includes(baseKind(k))).length;
      if (others < SPORT_RULE.otherVentures) return `集團要先有 ${SPORT_RULE.otherVentures} 個其他事業（聯盟審查母公司實力），目前 ${others} 個`;
      if (!inBbWindow(this.host.day())) return "球團只在休賽期交易（11 月到 1 月）";
    }
    return null;
  }

  /** ventureAct 的前置：在聯賽世界的副本上試做，指令通過才提交 */
  prepare(mall: number, s: MallState, vkey: string, action: string, args: Record<string, unknown>): Prepared {
    const sport = baseKind(vkey) as Sport;
    const v = (s.ventures as Ventures | undefined)?.[vkey];
    if (!v) return { error: "還沒開辦這個事業" };
    const w = structuredClone(this.world());
    const owner = { mall, vkey };
    const cash = walletOf(s, v);
    const fx: Effect[] = [];
    let cost = 0;
    if (action === "join") {
      const why = this.joinBlock(sport, s, vkey);
      if (why) return { error: why };
      const name = cleanGroupName(String(args.name ?? ""));
      const pref = String(args.pref ?? "");
      if (!name) return { error: "球隊名稱要 1–16 個字" };
      if (!(PREFS_SPORT as readonly string[]).includes(pref)) return { error: "沒有這個本據地" };
      if (sport === "baseball") {
        const c = clubOf(w, Number(args.club));
        if (!c) return { error: "沒有這支球團" };
        cost = bbPriceOf(c);
        if (cash < cost) return { error: `事業資金不足（收購價 ${yenText(cost)}）` };
        const why2 = claimClub(w, c.id, owner, name, pref);
        if (why2) return { error: why2 };
      } else {
        cost = SPORT_RULE.scFound;
        if (cash < cost) return { error: `事業資金不足（籌備費 ${yenText(cost)}）` };
        const why2 = createClub(w, owner, name, pref);
        if (why2) return { error: why2 };
      }
    } else {
      const c = clubByOwner(w, owner, sport);
      if (!c) return { error: "還沒有球隊" };
      const a = { ...args, op: action, sub: args.op } as unknown as SportsAction;
      const out = act(w, c, a, cash, fx, (category) => ownBrands(s, category));
      if (out.error) return { error: out.error };
      cost = out.cost ?? 0;
    }
    return {
      cost,
      commit: () => {
        this.cache = w;
        this.save();
        this.deliver(fx);
        this.givePerks(w, this.host.day());
      },
    };
  }

  /** 最近兩週遊戲日的大消息，給全市場新聞串 */
  headlines(): MarketNewsItem[] {
    const w = publicWorld(this.world());
    const today = this.host.day();
    const now = this.host.now();
    return w.news
      .filter((n) => n.big && today - n.day <= 14)
      .slice(0, 8)
      .map((n, i) => ({
        id: `sports-${n.sport}-${n.day}-${i}`,
        at: now - (today - n.day) * 4 * 3_600_000,
        scope: "macro" as const,
        target: null,
        subject: n.sport === "baseball" ? "職棒" : "足球",
        pct: 0,
        headline: n.text,
        body: "運動版消息。球隊主場與奪冠會帶動當地人潮，不直接影響股價。",
        sentiment: "neutral" as const,
        phase: null,
      }));
  }

  /** 自己球隊今天的比賽正在直播 */
  private onAir(w: SportsWorld, club: number | undefined): Pick<SportsView, "live"> {
    const m = club === undefined ? undefined : w.recent.find((x) => x.day === w.day && (x.home === club || x.away === club));
    if (!m) return {};
    const at = this.window(m.sport, m.day, m.home);
    const now = this.host.now();
    if (now < at.startMs || now >= at.endMs) return {};
    return { live: { match: { ...m, homeName: clubOf(w, m.home)?.name ?? "", awayName: clubOf(w, m.away)?.name ?? "" }, ...at } };
  }

  private window(sport: Sport, day: number, home: number): { startMs: number; endMs: number } {
    const [from, to] = airHours(sport, day, home);
    return { startMs: this.host.gameAt(day, from), endMs: this.host.gameAt(day, to) };
  }

  /** 轉播清單：不分玩家有沒有球隊事業都看得到 */
  /** 各聯盟戰績；新球季還沒開打（或足球休季、名次已升降）時給上一季的 */
  standings(): SportsStandings[] {
    const w = publicWorld(this.world());
    return (["baseball", "soccer"] as const).map((sport) => {
      const league = sport === "baseball" ? w.bb : w.sc;
      const now = leagueGroups(w, sport);
      const played = now.some((g) => g.rows.some((r) => r.w + r.l + r.d > 0));
      const past = w.last?.[sport];
      const last = !!past && (league.stage === "off" || !played);
      const stageText = league.stage === "off" ? "休賽期" : league.stage === "post" ? "季後賽" : played ? "例行賽進行中" : "球季還沒開打";
      return { sport, season: last ? past.season : league.season, stageText, last, groups: last ? past.groups : now };
    });
  }

  /** 任一球隊目前的球員名單 */
  roster(id: number): SportsRoster | null {
    const w = publicWorld(this.world());
    const c = w.clubs.find((x) => x.id === id);
    if (!c) return null;
    return { id: c.id, name: c.name, pref: c.pref, roster: [...c.roster].sort((a, b) => b.ovr - a.ovr).map((p) => this.player(w, p, 0)) };
  }

  airList(): SportsAirList {
    const w = this.world();
    const now = this.host.now();
    const top = topMatches(w);
    const matches = (w.aired ?? []).map((m) => {
      const at = this.window(m.sport, m.day, m.home);
      return { id: m.id, day: m.day, sport: m.sport, label: m.label, homeName: m.homeName, awayName: m.awayName, hour: airHours(m.sport, m.day, m.home)[0], ...at, top: top.has(m.id), ...(now >= at.endMs ? { score: [m.out.home, m.out.away] as [number, number] } : {}) };
    });
    return { nowMs: now, matches };
  }

  airMatch(id: number): SportsAirMatch | null {
    const found = this.world().aired?.find((m) => m.id === id);
    if (!found) return null;
    const { rank: _rank, out, ...m } = found;
    const at = this.window(m.sport, m.day, m.home);
    // 開賽前不給任何內容，免得爆雷
    const shown = this.host.now() < at.startMs ? { home: 0, away: 0, apps: [], stats: [], hurt: [] } : out;
    return { ...m, out: shown, ...at };
  }

  private player(w: SportsWorld, p: Player, scout: number): SportsPlayerView {
    return {
      id: p.id,
      name: p.name,
      age: ageOf(p, w.day),
      pos: p.pos,
      ovr: p.ovr,
      note: profileOf(w.clubs.find((c) => c.roster.includes(p))?.sport ?? (("投捕一二三游外".includes(p.pos)) ? "baseball" : "soccer"), p, PREFS_SPORT),
      ...(p.foreign ? { foreign: true } : {}),
      salary: p.salary,
      years: p.years,
      ...((p.hurt ?? 0) > w.day ? { hurtDays: p.hurt! - w.day } : {}),
      ...((p.grudge ?? 0) >= 60 ? { unhappy: true } : {}),
      apps: p.apps ?? 0,
      stat: p.stat ?? 0,
      ...(p.dev ? { dev: true } : {}),
      ...(p.farm ? { farm: true } : {}),
      ...(p.loanFrom !== undefined ? { loan: true } : {}),
      ...(p.fa !== undefined ? { fa: true } : {}),
      ...(p.form ? { form: p.form } : {}),
    };
  }

  view(mall: number, s: MallState, sport: Sport, peek?: number): SportsView {
    const real = this.world();
    const w = publicWorld(real);
    const vkey = instanceKeys(s.ventures, sport)[0] ?? null;
    const mine = vkey ? clubByOwner(w, { mall, vkey }, sport) : undefined;
    const scout = mine?.fac.scout ?? 0;
    const brief = (c: Club) => ({ id: c.id, name: c.name, pref: c.pref, tier: c.tier, strength: clubStrength(c), fame: Math.round(c.fame), player: !!c.owner, w: c.st.w, l: c.st.l, d: c.st.d, pts: c.st.pts, diff: c.st.rs - c.st.ra, ...(sport === "baseball" && !c.owner ? { price: bbPriceOf(c) } : {}) });
    const tiers = sport === "baseball" ? [0, 1] : [1, 2, 3, 4];
    const clubs = tiers.flatMap((t) => table(w, sport, t)).map(brief);
    const other = peek && peek !== mine?.id ? w.clubs.find((c) => c.id === peek && c.sport === sport) : undefined;
    const isMine = (p: Player) => (sport === "baseball" ? "投捕一二三游外" : "門衛中鋒").includes(p.pos);
    const stageText =
      sport === "baseball"
        ? w.bb.stage === "regular" ? `例行賽 第 ${w.bb.games} 場日` : w.bb.stage === "post" ? "季後賽" : "休賽期"
        : w.sc.stage === "regular" ? `第 ${w.sc.round} 節` : "休賽期";
    return {
      sport,
      day: w.day,
      season: sport === "baseball" ? w.bb.season : w.sc.season,
      stageText,
      club: mine
        ? {
            ...brief(mine),
            style: mine.style,
            ticket: mine.price,
            fac: mine.fac as Record<string, number>,
            capacity: capacityOf(mine),
            lastGate: mine.lastGate ?? 0,
            wagesDay: wagesPerDay(mine),
            upkeepDay: upkeepPerDay(mine),
            mediaDay: mediaPerDay(mine),
            titles: mine.titles ?? [],
            wish: mine.wish ?? [],
            roster: [...mine.roster].sort((a, b) => b.ovr - a.ovr).map((p) => ({ ...this.player(w, p, scout), fee: releaseFee(p) })),
            youth: (mine.youth ?? []).map((p) => this.player(w, p, scout)),
            shops: mine.shops ?? [],
            manager: mine.manager ?? null,
            stadium: mine.stadium ?? "public",
            rent: rentPerGame(mine),
            naming: mine.naming ?? null,
            namingOffer: namingAnnual(mine),
            seasonTicket: mine.seasonTicket !== false,
            seats: mine.seats ?? 0,
            books: mine.books ?? { cur: 0, past: [] },
            premium: Math.round(salaryPremium(mine) * 100) / 100,
            perks: (() => {
              const card = !!s.hq?.cardRate;
              const today = dayOfTick(s.tick);
              // 照目前人氣即時算（實際生效的值每天更新一次）
              const live: ClubPerks = {};
              for (const x of w.clubs) if (x.owner?.mall === mall) live[x.sport] = { until: today, power: perkPower(x.sport, x.tier, x.fame), name: x.name };
              const kinds = [...new Set(Object.keys((s.ventures ?? {}) as Ventures).map(baseKind))].filter((k) => PERK_KINDS.includes(k));
              return { mall: perkMall(live, today, card), ventures: kinds.map((k) => ({ kind: k, bonus: perkVenture(live, today, k, card) })), card, talent: Object.keys((s.ventures ?? {}) as Ventures).some((k) => baseKind(k) === "talent"), gain: Object.values(s.sportsPerks ?? {}).reduce((n, x) => n + (x?.gain ?? 0), 0) };
            })(),
            licence: sport === "soccer" && mine.tier > 1 ? licenceBlock(mine, mine.tier - 1) : null,
          }
        : null,
      joinBlock: mine ? null : this.joinBlock(sport, s, vkey),
      clubs,
      others: other ? { club: other.id, roster: [...other.roster].sort((a, b) => b.ovr - a.ovr).map((p) => ({ ...this.player(w, p, scout), fee: transferValue(sport, p, w.day) })) } : null,
      free: w.free.filter(isMine).sort((a, b) => b.ovr - a.ovr).slice(0, 30).map((p) => ({ ...this.player(w, p, scout), fee: signFee(p) * (p.fa !== undefined ? 2 : 1) })),
      draft: w.draft.filter(isMine).sort((a, b) => b.ovr + b.pot - a.ovr - a.pot).slice(0, 30).map((p) => this.player(w, p, scout)),
      offers: mine ? w.offers.filter((o) => o.to === mine.id).map((o) => ({ id: o.id, from: clubOf(w, o.from)?.name ?? "", player: mine.roster.find((p) => p.id === o.player)?.name ?? "", fee: o.fee, ...(o.give !== undefined ? { give: clubOf(w, o.from)?.roster.find((p) => p.id === o.give)?.name ?? "" } : {}) })) : [],
      challenges: mine ? w.friendlies.filter((f) => f.b === mine.id && !f.accepted).map((f) => ({ club: f.a, name: clubOf(w, f.a)?.name ?? "" })) : [],
      news: w.news.filter((n) => n.sport === sport).slice(0, 30).map((n) => ({ day: n.day, text: n.text, ...(n.big ? { big: true } : {}), ...(mine && n.clubs.includes(mine.id) ? { mine: true } : {}) })),
      matches: w.recent.filter((m) => m.sport === sport && mine && (m.home === mine.id || m.away === mine.id)).slice(0, 4).map((m) => ({ id: m.id, day: m.day, label: m.label, home: m.home, away: m.away, homeName: clubOf(w, m.home)?.name ?? "", awayName: clubOf(w, m.away)?.name ?? "", gate: m.gate, out: m.out, ...(m.rain ? { rain: true } : {}), ...(m.night ? { night: true } : {}) })),
      managers: (w.managers ?? []).filter((x) => x.sport === sport).sort((a, b) => b.skill - a.skill).map((x) => ({ id: x.id, name: x.name, style: x.style, skill: x.skill, salary: x.salary })),
      homeToday: !!mine && real.recent.some((m) => m.home === mine.id && m.day === real.day),
      nowMs: this.host.now(),
      ...this.onAir(real, mine?.id),
      rain: rainy(w.day),
      series: sport === "baseball" ? w.bb.series.map((x) => `${x.kind === "js" ? "日本一決定戰" : `${BB_LEAGUE_NAME[x.lg]!}高潮系列賽`}：${clubOf(w, x.a)?.name} ${x.wa}－${x.wb} ${clubOf(w, x.b)?.name}`) : Object.values(SC_TIER_NAME),
    };
  }
}
