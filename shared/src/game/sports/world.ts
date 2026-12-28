// 職業運動聯賽世界（全伺服器共用）：賽程、季後賽、升降級、盃賽、選秀、合約、轉隊、收支與玩家動作。
// 純函式、決定性：同一個種子、同一串動作，結果相同。錢不在這裡扣，只回傳 Effect 給伺服器入帳。
import type { SportsLeagueGroup } from "./view";
import { dayOfYmd, ymdOfDay } from "../calendar";
import { vScale } from "../economy";
import { facilityCost, BB_LEAGUE_NAME, FACILITIES, PREFS_SPORT, SC_TIER_NAME, SC_TIER_SIZE, SPORT_RULE, STYLES, bbClubName, scClubName, type FacilityId, type Sport } from "./data";
import { playBaseball, playSoccer, type MatchOut, type Side } from "./match";
import { weatherAt } from "../weather";
import { CATEGORY_BY_ID } from "../data";
import { FOOD_SLOTS, VENUE_FOODS, shopBuildCost, shopUpgradeCost, type KeibaShop } from "../deep/keibaRules";
import { FA_OVERSEAS, ROOKIE_CAP, SPONSOR_NAMES, designatedPerDay, faYears, genManager, managerBoost, minSalary, namingAnnual, rentPerGame, salaryFor, stadiumBonus, stadiumCost, stallIncome, type Manager, type Stadium } from "./extras";
import { ageOf, genPlayer, genRoster, growSeason, mix, retires, rng, salaryOf, type Player } from "./players";

export interface Owner {
  mall: number;
  vkey: string;
}
export interface Standing {
  w: number;
  l: number;
  d: number;
  pts: number;
  rs: number;
  ra: number;
}
export interface Club {
  id: number;
  sport: Sport;
  /** 棒球：聯盟 0／1；足球：級別 1–4 */
  tier: number;
  name: string;
  pref: string;
  owner?: Owner;
  roster: Player[];
  style: string;
  fac: Partial<Record<FacilityId, number>>;
  /** 票價倍率 0.7–1.5 */
  price: number;
  fame: number;
  /** NPC 的補強期到哪一天 */
  drive?: number;
  st: Standing;
  /** 選秀志願（新人 id） */
  wish?: number[];
  titles?: string[];
  lastGate?: number;
  manager?: Manager;
  stadium?: Stadium;
  naming?: { sponsor: string; annual: number; until: number };
  /** 有沒有賣季票、這季賣出幾席 */
  seasonTicket?: boolean;
  seats?: number;
  /** 青訓學院的青年選手 */
  youth?: Player[];
  shops?: KeibaShop[];
  /** 本季與過去三季的損益 */
  books?: { cur: number; past: number[] };
  streak?: number;
  /** 集團其他事業帶來的加成（伺服器每次推進前寫入） */
  syn?: { rail?: boolean; food?: boolean; ads?: boolean; hotel?: boolean; talent?: boolean; tech?: boolean };
}
export interface News {
  day: number;
  sport: Sport;
  text: string;
  /** 和哪些球隊有關 */
  clubs: number[];
  big?: boolean;
}
export interface MatchRec {
  id: number;
  day: number;
  sport: Sport;
  label: string;
  home: number;
  away: number;
  out: MatchOut;
  gate: number;
  rain?: boolean;
  night?: boolean;
}
/** 當天打完的每一場（含 NPC 對 NPC），給週刊寫球界版；每個遊戲日清掉重記 */
export interface TodayMatch {
  day: number;
  home: number;
  away: number;
  hs: number;
  as: number;
  label: string;
  stats: number[];
  hurt: number[];
  comeback?: boolean;
}
/** 轉播用：每一場都留事件；隊名存快照（球團之後可能改名） */
export interface AiredMatch extends MatchRec {
  homeName: string;
  awayName: string;
  /** 挑「焦點場次」用的分數 */
  rank: number;
}
export interface Series {
  kind: "cs1" | "cs2" | "js";
  lg: number;
  a: number;
  b: number;
  wa: number;
  wb: number;
  need: number;
  winner?: number;
}
export interface Offer {
  id: number;
  from: number;
  to: number;
  player: number;
  fee: number;
  day: number;
  /** 拿自己的哪一位來換 */
  give?: number;
}
export interface SportsWorld {
  v: 1;
  seed: number;
  day: number;
  nextId: number;
  clubs: Club[];
  /** 上一季的最終戰績（新球季開打前畫面用） */
  last?: Partial<Record<Sport, { season: number; groups: SportsLeagueGroup[] }>>;
  bb: { season: number; stage: "regular" | "post" | "off"; games: number; series: Series[]; champion?: number };
  sc: { season: number; round: number; stage: "regular" | "off"; cup: number[]; cupRound: number };
  free: Player[];
  /** 等著出道的 AI 新人（伺服器每次推進前放進來） */
  prospects?: { id: string; sport: Sport; name: string; persona: string }[];
  usedProspects?: string[];
  draft: Player[];
  offers: Offer[];
  friendlies: { a: number; b: number; accepted?: boolean; day: number }[];
  news: News[];
  recent: MatchRec[];
  aired?: AiredMatch[];
  /** 不公開轉播的球隊（測試商場的；伺服器推進前寫入） */
  unlisted?: number[];
  today?: TodayMatch[];
  managers?: Manager[];
  /** 聯盟盃（足球甲乙丙級） */
  lcup?: number[];
  lcupRound?: number;
  /** 今天有大賽事的府縣（日本一決定戰、盃賽決賽） */
  eventPrefs?: string[];
}
/** 要入帳到某支玩家球隊的錢與訊息 */
export interface Effect {
  club: number;
  rev: number;
  cost: number;
  log?: string;
  /** 主場比賽日、奪冠：商場客流加成 */
  homeGame?: boolean;
  champion?: boolean;
  /** 連勝特賣、醜聞 */
  streak?: boolean;
  scandal?: boolean;
}

const emptyStanding = (): Standing => ({ w: 0, l: 0, d: 0, pts: 0, rs: 0, ra: 0 });
const bbLevel = 58;
const scLevel: Record<number, number> = { 1: 62, 2: 52, 3: 45, 4: 37 };
const nid = (w: SportsWorld) => () => w.nextId++;
export const clubOf = (w: SportsWorld, id: number): Club | undefined => w.clubs.find((c) => c.id === id);
export const clubByOwner = (w: SportsWorld, o: Owner, sport: Sport): Club | undefined => w.clubs.find((c) => c.sport === sport && c.owner?.mall === o.mall && c.owner.vkey === o.vkey);

const bbSeasonOf = (day: number) => {
  const { y, m, d } = ymdOfDay(day);
  return m * 100 + d >= 325 ? y : y - 1;
};
const scSeasonOf = (day: number) => {
  const { y, m } = ymdOfDay(day);
  return m >= 7 ? y : y - 1;
};

export function initWorld(seed: number, day: number): SportsWorld {
  const w: SportsWorld = { v: 1, seed, day: day - 1, nextId: 1, clubs: [], bb: { season: bbSeasonOf(day), stage: "off", games: 0, series: [] }, sc: { season: scSeasonOf(day), round: 0, stage: "off", cup: [], cupRound: 0 }, free: [], draft: [], offers: [], friendlies: [], news: [], recent: [] };
  const next = nid(w);
  const add = (sport: Sport, tier: number, name: string, pref: string, level: number, n: number) => {
    const id = next();
    w.clubs.push({ id, sport, tier, name, pref, roster: genRoster(sport, next, mix(seed, id), day, level), style: Object.keys(STYLES[sport])[n % 4]!, fac: { seats: sport === "soccer" ? Math.max(0, 4 - tier) : 2 }, price: 1, fame: sport === "baseball" ? 40 + (mix(seed, id) % 30) : Math.max(5, 60 - tier * 12 + (mix(seed, id) % 15)), st: emptyStanding() });
  };
  const bbPref = ["北海道", "宮城縣", "埼玉縣", "千葉縣", "東京都", "神奈川縣", "東京都", "愛知縣", "大阪府", "兵庫縣", "廣島縣", "福岡縣"];
  bbPref.forEach((p, i) => add("baseball", i % 2, bbClubName(p, i), p, bbLevel + (mix(seed, i, 9) % 9) - 4, i));
  let n = 0;
  for (const tier of [1, 2, 3, 4]) for (let i = 0; i < SC_TIER_SIZE[tier]!; i++, n++) add("soccer", tier, scClubName(PREFS_SPORT[n % PREFS_SPORT.length]!, n), PREFS_SPORT[n % PREFS_SPORT.length]!, scLevel[tier]! + (mix(seed, n, 8) % 9) - 4, n);
  ensureManagers(w);
  restock(w);
  // 開在賽季中：直接進例行賽
  const md = ymdOfDay(day).m * 100 + ymdOfDay(day).d;
  if (md >= 328 && md <= 1005) w.bb.stage = "regular";
  if (md >= 808 || md <= 530) w.sc.stage = "regular";
  return w;
}

function news(w: SportsWorld, sport: Sport, text: string, clubs: number[], big = false): void {
  w.news.unshift({ day: w.day, sport, text, clubs, ...(big ? { big } : {}) });
  if (w.news.length > 120) w.news.length = 120;
}

// ───────── 收支 ─────────
export const capacityOf = (c: Club): number => (c.sport === "baseball" ? 15_000 : 8_000) + (c.fac.seats ?? 0) * 7_000;
export const rainy = (day: number): boolean => ["rain", "storm", "typhoon", "snow"].includes(weatherAt(day, 14).kind);
export const supportCount = (c: Club): number => c.roster.filter((p) => !p.dev).length;
const DEMAND: Record<number, number> = { 1: 16_000, 2: 8_000, 3: 4_500, 4: 2_000 };
export function attendance(home: Club, away: Club, seed: number): number {
  const base = home.sport === "baseball" ? 22_000 : DEMAND[home.tier]!;
  const played = home.st.w + home.st.l;
  const rate = played ? home.st.w / played : 0.5;
  const price = Math.max(0.3, 1 - Math.max(0, home.price - 1.2) * 2.5 - (home.price - 1) * 0.5);
  const derby = home.pref === away.pref ? 1.3 : 1;
  const want = base * (0.6 + home.fame / 100) * (0.75 + 0.5 * rate) * price * derby * (1 + 0.03 * (home.fac.screen ?? 0)) * (home.syn?.rail ? 1.08 : 1) * (home.syn?.hotel ? 1.03 : 1) * (0.9 + (seed % 200) / 1000);
  return Math.round(Math.min(capacityOf(home), want));
}
const gateOf = (c: Club, crowd: number): number => Math.round(crowd * vScale(c.sport === "baseball" ? 100 : 350) * c.price * (1 + 0.12 * (c.fac.fanzone ?? 0)) * (c.syn?.food ? 1.08 : 1));
/** 每天的轉播分配與贊助 */
export const mediaPerDay = (c: Club): number => {
  const year = c.sport === "baseball" ? vScale(110_000_000) : [0, vScale(110_000_000), vScale(80_000_000), vScale(65_000_000), vScale(40_000_000)][c.tier]!;
  return Math.round((year * (0.6 + c.fame / 100) * (1 + 0.04 * (c.fac.screen ?? 0)) * (c.syn?.ads ? 1.1 : 1)) / 365);
};
export const wagesPerDay = (c: Club): number => Math.round((c.roster.reduce((n, p) => n + (p.loanFrom === undefined ? p.salary : Math.round(p.salary * 0.5)), 0) + (c.manager?.salary ?? 0)) / 365);
export const upkeepPerDay = (c: Club): number => {
  const year = c.sport === "baseball" ? vScale(50_000_000) : [0, vScale(30_000_000), vScale(15_000_000), vScale(7_000_000), vScale(3_000_000)][c.tier]!;
  const fac = Object.entries(c.fac).reduce((n, [id, lv]) => n + facilityCost(c.sport, id as FacilityId, lv ?? 0) * 0.02, 0);
  return Math.round((year + fac) / 365) + designatedPerDay(c);
};

// ───────── 比賽 ─────────
const side = (c: Club, home: boolean): Side => ({ players: c.roster.map((p) => (p.form ? { ...p, ovr: p.ovr + p.form } : p)), style: c.style, boost: (home ? 2 : 0) + managerBoost(c) });

function record(st: Standing, mine: number, theirs: number, sport: Sport): void {
  st.rs += mine;
  st.ra += theirs;
  if (mine > theirs) {
    st.w++;
    st.pts += sport === "soccer" ? 3 : 0;
  } else if (mine < theirs) st.l++;
  else {
    st.d++;
    st.pts += sport === "soccer" ? 1 : 0;
  }
}

/** 每個項目保留最近幾個比賽日的全部場次 */
const AIR_DAYS = 2;
const STARS = 12;
const starCache = new WeakMap<SportsWorld, Map<string, Set<number>>>();
/** 該項目實力前幾名的現役球員 */
export function starsOf(w: SportsWorld, sport: Sport): Set<number> {
  const all = w.clubs.filter((c) => c.sport === sport).flatMap((c) => c.roster);
  return new Set(all.sort((a, b) => b.ovr - a.ovr || a.id - b.id).slice(0, STARS).map((p) => p.id));
}

/**
 * 記下一場可轉播的比賽。焦點分數：決賽／季後賽 → 玩家球隊 → 球星出賽與戰力接近，再加一點每天不同的偏好，免得老是同一隊。
 * 不取比賽亂數、不動 nextId。
 */
function air(w: SportsWorld, home: Club, away: Club, m: Omit<MatchRec, "id" | "day" | "sport" | "home" | "away">): void {
  if (w.unlisted?.includes(home.id) || w.unlisted?.includes(away.id)) return;
  const cache = starCache.get(w) ?? new Map<string, Set<number>>();
  starCache.set(w, cache);
  const key = `${w.day}-${home.sport}`;
  const stars = cache.get(key) ?? starsOf(w, home.sport);
  cache.set(key, stars);
  const rank =
    (/日本一|決賽|高潮|附加賽/.test(m.label) ? 1_000_000 : 0) +
    (home.owner || away.owner ? 10_000 : 0) +
    m.out.apps.filter((id) => stars.has(id)).length * 100 +
    Math.max(0, 99 - Math.abs(clubStrength(home) - clubStrength(away))) +
    (mix(w.seed, w.day, home.id, 77) % 600);
  const list = w.aired ?? [];
  const id = w.day * 1000 + list.filter((x) => x.day === w.day).length;
  const entry: AiredMatch = { ...m, id, day: w.day, sport: home.sport, home: home.id, away: away.id, homeName: home.name, awayName: away.name, rank };
  const days = [...new Set([w.day, ...list.filter((x) => x.sport === home.sport).map((x) => x.day)])].slice(0, AIR_DAYS);
  w.aired = [entry, ...list].filter((x) => x.sport !== home.sport || days.includes(x.day));
}

/** 每天每個項目的焦點場次 id */
export function topMatches(w: SportsWorld): Set<number> {
  const best = new Map<string, AiredMatch>();
  for (const m of w.aired ?? []) {
    const key = `${m.day}-${m.sport}`;
    const old = best.get(key);
    if (!old || m.rank > old.rank) best.set(key, m);
  }
  return new Set([...best.values()].map((m) => m.id));
}

export function playMatch(w: SportsWorld, home: Club, away: Club, label: string, fx: Effect[], opts: { league?: boolean; gateSplit?: boolean } = {}): MatchOut {
  const seed = mix(w.seed, w.day, home.id, away.id);
  const keep = !!(home.owner || away.owner);
  // 事件每場都算（不影響亂數），轉播要用；要不要存另外決定
  const out = home.sport === "baseball" ? playBaseball(side(home, true), side(away, false), seed, w.day, home.st.w + home.st.l, true) : playSoccer(side(home, true), side(away, false), seed, w.day, true);
  if (opts.league) {
    record(home.st, out.home, out.away, home.sport);
    record(away.st, out.away, out.home, away.sport);
  }
  for (const c of [home, away]) {
    for (const p of c.roster) {
      if (out.apps.includes(p.id)) p.apps = (p.apps ?? 0) + 1;
      p.stat = (p.stat ?? 0) + out.stats.filter((x) => x === p.id).length;
      if (out.hurt.includes(p.id) && rng(mix(seed, p.id))() > 0.25 * (c.fac.medical ?? 0) + (c === home ? 0.1 * (c.fac.pitch ?? 0) : 0)) {
        const days = 7 + (mix(seed, p.id) % 40);
        p.hurt = w.day + days;
        if (c.owner) news(w, c.sport, `${c.name}的${p.name}受傷，預計休養 ${days} 天。`, [c.id]);
      }
    }
    const won = c === home ? out.home > out.away : out.away > out.home;
    // 和局不增不減（足球四成是和局）
    if (out.home !== out.away) c.fame = Math.max(5, Math.min(100, c.fame + (won ? 0.12 : -0.12)));
    if (c.owner && opts.league) {
      c.streak = won ? (c.streak ?? 0) + 1 : 0;
      if (c.streak === 8) {
        news(w, c.sport, `🔥 ${c.name}八連勝！本據地掀起熱潮。`, [c.id], true);
        fx.push({ club: c.id, rev: 0, cost: 0, streak: true });
      }
    }
  }
  (w.today ??= []).push({ day: w.day, home: home.id, away: away.id, hs: out.home, as: out.away, label, stats: out.stats, hurt: out.hurt, ...(out.comeback ? { comeback: true } : {}) });
  const wet = rainy(w.day);
  let crowd = attendance(home, away, seed);
  if (wet && !home.fac.roof) crowd = Math.round(crowd * 0.85);
  if (home.syn?.talent) crowd = Math.min(capacityOf(home), Math.round(crowd * 1.05));
  home.lastGate = crowd;
  const night = (home.fac.screen ?? 0) > 0;
  air(w, home, away, { label, out, gate: crowd, ...(wet ? { rain: true } : {}), ...(night ? { night: true } : {}) });
  const paying = opts.league ? Math.max(0, crowd - (home.seats ?? 0)) : crowd;
  const gate = Math.round(gateOf(home, paying) * stadiumBonus(home.stadium) * (home.syn?.tech ? 1.04 : 1));
  if (home.owner) {
    const merch = Math.round(crowd * vScale(8) * (home.fame / 50) * (1 + 0.25 * (home.fac.fanzone ?? 0)));
    const box = (home.stadium ?? "public") === "public" ? 0 : Math.round((home.fac.box ?? 0) * vScale(home.sport === "baseball" ? 500_000 : 120_000) * (home.fame / 100));
    const stalls = stallIncome(home.shops ?? [], crowd);
    // 集團的鐵路、飯店吃到比賽日人潮
    const link = Math.round(gate * ((home.syn?.rail ? 0.03 : 0) + (home.syn?.hotel ? 0.03 : 0)));
    const total = gate + merch + box + stalls + link;
    fx.push({ club: home.id, rev: opts.gateSplit ? Math.round(total / 2) : total, cost: rentPerGame(home), homeGame: true });
  }
  if (away.owner) fx.push({ club: away.id, rev: opts.gateSplit ? Math.round(gate / 2) : 0, cost: vScale(away.sport === "baseball" ? 500_000 : 250_000) });
  if (keep) {
    w.recent.unshift({ id: w.nextId++, day: w.day, sport: home.sport, label, home: home.id, away: away.id, out, gate: crowd, ...(wet ? { rain: true } : {}), ...(night ? { night: true } : {}) });
    if (/日本一|決賽/.test(label)) (w.eventPrefs ??= []).push(home.pref, away.pref);
    // 事件很占空間：每支玩家球隊只留最近 4 場
    const seen = new Map<number, number>();
    w.recent = w.recent.filter((m) => {
      let ok = false;
      for (const id of [m.home, m.away]) {
        if (!clubOf(w, id)?.owner) continue;
        const n = seen.get(id) ?? 0;
        if (n < 4) ok = true;
        seen.set(id, n + 1);
      }
      return ok;
    });
    if (home.owner && away.owner) news(w, home.sport, `${label}：${home.name} ${out.home}－${out.away} ${away.name}。`, [home.id, away.id], true);
  }
  return out;
}

/** 循環賽第 k 輪的對戰（圓桌法） */
function roundPairs(ids: number[], k: number): [number, number][] {
  const n = ids.length;
  const rest = ids.slice(1);
  const turn = k % (n - 1);
  const ring = [ids[0]!, ...rest.slice(turn), ...rest.slice(0, turn)];
  const flip = Math.floor(k / (n - 1)) % 2 === 1;
  const out: [number, number][] = [];
  for (let i = 0; i < n / 2; i++) {
    const a = ring[i]!;
    const b = ring[n - 1 - i]!;
    // 固定的那一隊每輪交換主客場；其他隊沿圓桌移動、位置奇偶改變就會交換
    const swap = flip !== ((i === 0 ? k : i) % 2 === 1);
    out.push(swap ? [b, a] : [a, b]);
  }
  return out;
}

export const table = (w: SportsWorld, sport: Sport, tier: number): Club[] =>
  w.clubs
    .filter((c) => c.sport === sport && c.tier === tier)
    .sort((a, b) =>
      sport === "soccer"
        ? b.st.pts - a.st.pts || b.st.rs - b.st.ra - (a.st.rs - a.st.ra) || b.st.rs - a.st.rs || a.id - b.id
        : b.st.w / Math.max(1, b.st.w + b.st.l) - a.st.w / Math.max(1, a.st.w + a.st.l) || b.st.w - a.st.w || a.id - b.id,
    );

export const leagueGroups = (w: SportsWorld, sport: Sport): SportsLeagueGroup[] =>
  (sport === "baseball" ? [0, 1] : [1, 2, 3, 4]).map((t) => ({
    name: sport === "baseball" ? BB_LEAGUE_NAME[t]! : SC_TIER_NAME[t]!,
    rows: table(w, sport, t).map((c) => ({ id: c.id, name: c.name, pref: c.pref, player: !!c.owner, w: c.st.w, l: c.st.l, d: c.st.d, pts: c.st.pts, diff: c.st.rs - c.st.ra })),
  }));

function champion(w: SportsWorld, c: Club, title: string, fx: Effect[], prize: number): void {
  (c.titles ??= []).unshift(title);
  c.fame = Math.min(100, c.fame + 8);
  news(w, c.sport, `🏆 ${c.name}奪得${title}！`, [c.id], true);
  if (c.owner) fx.push({ club: c.id, rev: prize, cost: 0, log: `🏆 ${c.name}奪得${title}！`, champion: true });
}

// ───────── 棒球一天 ─────────
function baseballDay(w: SportsWorld, fx: Effect[]): void {
  const { y, m, d, dow } = ymdOfDay(w.day);
  const md = m * 100 + d;
  const bb = w.bb;
  const clubs = w.clubs.filter((c) => c.sport === "baseball");
  if (md === 325) {
    bb.season = y;
    bb.stage = "regular";
    bb.games = 0;
    bb.series = [];
    delete bb.champion;
    for (const c of clubs) c.st = emptyStanding();
    news(w, "baseball", `${y} 年球季即將開幕。`, []);
  }
  // 熱身賽：玩家球隊隔天打一場，不算戰績、門票對分
  if (md >= 308 && md <= 324 && d % 3 === 0)
    for (const c of clubs.filter((x) => x.owner)) {
      const foes = clubs.filter((x) => x !== c && !x.owner);
      playMatch(w, c, foes[mix(w.seed, w.day, c.id) % foes.length]!, "熱身賽", fx, { gateSplit: true });
    }
  if (md === 325) sellSeats(w, "baseball", fx);
  if (bb.stage === "regular" && md >= 328 && md <= 1005 && dow !== 1 && bb.games < 143) {
    const lg = [0, 1].map((t) => clubs.filter((c) => c.tier === t).map((c) => c.id).sort((a, b) => a - b));
    const inter = m === 6 && d <= 20;
    const pairs: [number, number][] = inter ? lg[0]!.map((id, i) => (bb.games % 2 ? [lg[1]![(i + bb.games) % 6]!, id] : [id, lg[1]![(i + bb.games) % 6]!]) as [number, number]) : [...roundPairs(lg[0]!, bb.games), ...roundPairs(lg[1]!, bb.games)];
    for (const [h, a] of pairs) playMatch(w, clubOf(w, h)!, clubOf(w, a)!, inter ? "交流戰" : "例行賽", fx, { league: true });
    bb.games++;
  }
  if (bb.stage === "regular" && (md > 1005 || bb.games >= 143) && md >= 1001) {
    bb.stage = "post";
    (w.last ??= {}).baseball = { season: bb.season, groups: leagueGroups(w, "baseball") };
    bb.series = [0, 1].map((lg) => {
      const t = table(w, "baseball", lg);
      champion(w, t[0]!, `${bb.season} 年${BB_LEAGUE_NAME[lg]!}優勝`, fx, vScale(30_000_000));
      return { kind: "cs1" as const, lg, a: t[1]!.id, b: t[2]!.id, wa: 0, wb: 0, need: 2 };
    });
  } else if (bb.stage === "post") {
    for (const s of bb.series.filter((x) => x.winner === undefined)) {
      const n = s.wa + s.wb;
      const hi = clubOf(w, s.a)!;
      const lo = clubOf(w, s.b)!;
      const homeA = s.kind !== "js" || n < 2 || n >= 5;
      const out = playMatch(w, homeA ? hi : lo, homeA ? lo : hi, s.kind === "js" ? `日本一決定戰 第${n + 1}戰` : `高潮系列賽 第${n + 1}戰`, fx);
      if (out.home !== out.away) {
        if (out.home > out.away === homeA) s.wa++;
        else s.wb++;
      } else s.wa += s.kind === "js" ? 0 : 1; // 高潮系列賽和局算上位球隊贏
      if (s.wa >= s.need) s.winner = s.a;
      else if (s.wb >= s.need + (s.kind === "cs2" ? 1 : 0)) s.winner = s.b;
    }
    // 下一輪
    for (const lg of [0, 1]) {
      const first = bb.series.find((s) => s.kind === "cs1" && s.lg === lg);
      if (first?.winner !== undefined && !bb.series.some((s) => s.kind === "cs2" && s.lg === lg)) bb.series.push({ kind: "cs2", lg, a: table(w, "baseball", lg)[0]!.id, b: first.winner, wa: 1, wb: 0, need: 4 });
    }
    const finals = bb.series.filter((s) => s.kind === "cs2");
    const js = bb.series.find((s) => s.kind === "js");
    if (!js && finals.length === 2 && finals.every((s) => s.winner !== undefined)) bb.series.push({ kind: "js", lg: 0, a: finals[0]!.winner!, b: finals[1]!.winner!, wa: 0, wb: 0, need: 4 });
    if (js?.winner !== undefined) {
      bb.champion = js.winner;
      champion(w, clubOf(w, js.winner)!, `${bb.season} 年日本一`, fx, vScale(100_000_000));
      bb.stage = "off";
    }
  }
  if (md === 1010) makeDraft(w, "baseball", 120);
  if (md === 1026) runDraft(w, "baseball", fx);
  if (md === 1105) seasonTurn(w, "baseball", fx);
  if (md === 120) fillNpc(w, "baseball");
}

// ───────── 足球一天 ─────────
function soccerDay(w: SportsWorld, fx: Effect[]): void {
  const { y, m, d, dow } = ymdOfDay(w.day);
  const md = m * 100 + d;
  const sc = w.sc;
  const clubs = w.clubs.filter((c) => c.sport === "soccer");
  if (md === 801) {
    sc.season = y;
    sc.stage = "regular";
    sc.round = 0;
    sc.cupRound = 0;
    sc.cup = [1, 2, 3, 4].flatMap((t) => table(w, "soccer", t).slice(0, t === 4 ? 4 : 20)).map((c) => c.id);
    for (const c of clubs) c.st = emptyStanding();
    news(w, "soccer", `${y}-${(y + 1) % 100} 球季開幕。`, []);
    w.lcup = clubs.filter((c) => c.tier <= 3).map((c) => c.id);
    w.lcupRound = 0;
    sellSeats(w, "soccer", fx);
  }
  if (md === 610) youthIntake(w);
  // 聯盟盃：甲乙丙級，每月第二個週三
  const lc = w.lcup ?? [];
  if (sc.stage === "regular" && dow === 3 && d > 7 && d <= 14 && m !== 8 && m !== 1 && lc.length > 1) {
    w.lcup = knockout(w, lc, `聯盟盃 ${lc.length <= 2 ? "決賽" : `第${(w.lcupRound ?? 0) + 1}輪`}`, (w.lcupRound ?? 0) + 100, fx);
    w.lcupRound = (w.lcupRound ?? 0) + 1;
    if (w.lcup.length === 1) champion(w, clubOf(w, w.lcup[0]!)!, `${sc.season} 年聯盟盃`, fx, vScale(12_000_000));
  }
  const winter = m === 1;
  if (sc.stage === "regular" && dow === 6 && !winter && (md >= 808 || md <= 530)) {
    for (const tier of [1, 2, 3, 4]) {
      const ids = clubs.filter((c) => c.tier === tier).map((c) => c.id).sort((a, b) => a - b);
      if (sc.round >= (ids.length - 1) * 2) continue;
      for (const [h, a] of roundPairs(ids, sc.round)) playMatch(w, clubOf(w, h)!, clubOf(w, a)!, `${SC_TIER_NAME[tier]!} 第${sc.round + 1}節`, fx, { league: true });
    }
    sc.round++;
  }
  // 盃賽：每月第一個週三一輪，64 隊單淘汰
  if (sc.stage === "regular" && dow === 3 && d <= 7 && m !== 8 && !winter && sc.cup.length > 1) {
    sc.cup = knockout(w, sc.cup, `天皇盃 ${sc.cup.length <= 2 ? "決賽" : `第${sc.cupRound + 1}輪`}`, sc.cupRound, fx);
    sc.cupRound++;
    if (sc.cup.length === 1) champion(w, clubOf(w, sc.cup[0]!)!, `${sc.season} 年天皇盃`, fx, vScale(20_000_000));
  }
  if (md === 602 && sc.stage === "regular") promote(w, fx);
  if (md === 605) seasonTurn(w, "soccer", fx);
  if (md === 620) {
    makeDraft(w, "soccer", 120);
    runDraft(w, "soccer", fx);
  }
  if (md === 715) fillNpc(w, "soccer");
}

/** 單淘汰一輪 */
function knockout(w: SportsWorld, ids: number[], label: string, round: number, fx: Effect[]): number[] {
  const order = [...ids].sort((a, b) => mix(w.seed, w.sc.season, round, a) - mix(w.seed, w.sc.season, round, b));
  const left: number[] = [];
  for (let i = 0; i + 1 < order.length; i += 2) {
    const a = clubOf(w, order[i]!)!;
    const b = clubOf(w, order[i + 1]!)!;
    const out = playMatch(w, a, b, label, fx);
    left.push(out.home > out.away || (out.home === out.away && mix(w.seed, w.day, a.id) % 2 === 0) ? a.id : b.id);
  }
  if (order.length % 2) left.push(order[order.length - 1]!);
  return left;
}

/** 開幕時賣季票：一次收錢（七折），那些座位之後不另外收門票 */
function sellSeats(w: SportsWorld, sport: Sport, fx: Effect[]): void {
  for (const c of w.clubs) {
    if (c.sport !== sport || !c.owner) continue;
    c.seats = c.seasonTicket === false ? 0 : Math.round(Math.min(0.5, c.fame / 200) * (sport === "baseball" ? 20_000 : DEMAND[c.tier]!));
    const rev = Math.round(c.seats * (sport === "baseball" ? 71 : 19) * gateOf(c, 1) * 0.7);
    if (rev) fx.push({ club: c.id, rev, cost: 0, log: `🎫 ${c.name}季票賣出 ${c.seats.toLocaleString("zh-TW")} 席。` });
  }
}

/** AI 生成的新人名字先用掉，沒有就維持程式取的名字 */
function debut(w: SportsWorld, sport: Sport, p: Player): Player {
  const i = (w.prospects ?? []).findIndex((x) => x.sport === sport);
  if (i < 0) return p;
  const [n] = w.prospects!.splice(i, 1);
  p.name = n!.name;
  p.persona = n!.persona;
  p.prospect = n!.id;
  delete p.foreign;
  (w.usedProspects ??= []).push(n!.id);
  return p;
}

/** 自由球員市場每個運動至少留這麼多人 */
export const FREE_FLOOR = 24;

export function restock(w: SportsWorld): void {
  const next = nid(w);
  for (const sport of ["baseball", "soccer"] as const) {
    let have = w.free.filter((p) => isSportPlayer(p, sport)).length;
    while (have++ < FREE_FLOOR) {
      const id = next();
      const r = rng(mix(w.seed, id, 31));
      const p = genPlayer(sport, id, w.seed, w.day, sport === "baseball" ? bbLevel - 14 + Math.floor(r() * 12) : scLevel[4]! - 4 + Math.floor(r() * 16));
      p.years = 0;
      w.free.push(p.foreign || r() < 0.6 ? p : debut(w, sport, p));
    }
  }
}

function youthIntake(w: SportsWorld): void {
  const next = nid(w);
  for (const c of w.clubs) {
    const lv = c.fac.academy ?? 0;
    if (c.sport !== "soccer" || !c.owner) continue;
    c.youth = Array.from({ length: lv ? 4 + lv * 2 : 0 }, () => {
      const id = next();
      const r = rng(mix(w.seed, id, 9));
      const p = genPlayer("soccer", id, w.seed, w.day, 22 + lv * 2, { age: 17, foreign: false });
      p.pot = Math.min(97, p.ovr + 14 + Math.floor(Math.pow(r(), 1.5) * (25 + lv * 7)));
      p.salary = Math.min(ROOKIE_CAP, salaryFor(c, p.ovr));
      p.service = 0;
      return debut(w, "soccer", p);
    });
  }
}

/** 能不能升到這一級（俱樂部執照） */
export function licenceBlock(c: Club, tier: number): string | null {
  if ((c.fac.seats ?? 0) < SPORT_RULE.license[tier]!) return `看台要到 Lv.${SPORT_RULE.license[tier]}`;
  if (tier <= 2 && (c.fac.academy ?? 0) < 1) return "要有青訓學院";
  const past = c.books?.past ?? [];
  if (past.length >= 3 && past.slice(-3).every((n) => n < 0)) return "財務審查沒過（連續 3 季虧損）";
  return null;
}
export const licensed = (c: Club, tier: number): boolean => !licenceBlock(c, tier);

function promote(w: SportsWorld, fx: Effect[]): void {
  w.sc.stage = "off";
  (w.last ??= {}).soccer = { season: w.sc.season, groups: leagueGroups(w, "soccer") };
  const tables = [1, 2, 3, 4].map((t) => table(w, "soccer", t));
  const moves: [Club, number][] = [];
  tables.forEach((t, i) => champion(w, t[0]!, `${w.sc.season} 年${SC_TIER_NAME[i + 1]!}冠軍`, fx, vScale([60_000_000, 15_000_000, 6_000_000, 2_000_000][i]!)));
  for (const upper of [1, 2, 3]) {
    const slots = upper === 3 ? 2 : 3;
    const low = tables[upper]!.filter((c) => !c.owner || licensed(c, upper));
    let up = low.slice(0, slots);
    if (slots === 3) {
      // 前 2 名直升，3–6 名附加賽爭 1 席
      const po = low.slice(2, 6);
      // 全國聯賽升上丙級：前 2 名直接升
      const win = (a: Club, b: Club) => {
        const out = playMatch(w, a, b, "升級附加賽", fx);
        return out.home >= out.away ? a : b;
      };
      up = [...low.slice(0, 2), win(win(po[0]!, po[3]!), win(po[1]!, po[2]!))];
    }
    const down = tables[upper - 1]!.slice(-up.length);
    for (const c of up) moves.push([c, upper]);
    for (const c of down) moves.push([c, upper + 1]);
  }
  for (const [c, tier] of moves) {
    const rise = tier < c.tier;
    c.tier = tier;
    if (c.owner) {
      news(w, "soccer", `${c.name}${rise ? "升上" : "降到"}${SC_TIER_NAME[tier]!}。`, [c.id], true);
      fx.push({ club: c.id, rev: 0, cost: 0, log: `⚽ ${c.name}${rise ? "升級" : "降級"}：下季在${SC_TIER_NAME[tier]!}。` });
    }
  }
  for (const c of w.clubs) if (c.sport === "soccer" && c.owner && c.tier > 1 && !licensed(c, c.tier - 1)) fx.push({ club: c.id, rev: 0, cost: 0, log: `📋 ${licenceBlock(c, c.tier - 1)}：就算排名夠也拿不到上一級的執照。` });
}

// ───────── 選秀、合約、補人 ─────────
function makeDraft(w: SportsWorld, sport: Sport, n: number): void {
  const next = nid(w);
  w.draft = Array.from({ length: n }, () => {
    const id = next();
    const r = rng(mix(w.seed, id));
    const p = genPlayer(sport, id, w.seed, w.day, sport === "baseball" ? 40 : 34, { age: r() < 0.5 ? 18 : 22, foreign: false });
    p.pot = Math.min(97, p.ovr + 10 + Math.floor(Math.pow(r(), 1.6) * 45));
    p.service = 0;
    return debut(w, sport, p);
  });
  if (sport === "baseball") news(w, sport, "選秀名單公布，各球團開始評估。", [], true);
}

function runDraft(w: SportsWorld, sport: Sport, fx: Effect[]): void {
  // 戰績差的先選；第一指名撞在一起抽籤
  const order = w.clubs.filter((c) => c.sport === sport).sort((a, b) => a.st.w - b.st.w || a.st.pts - b.st.pts || a.id - b.id);
  const pool = () => [...w.draft].sort((a, b) => b.ovr + b.pot - (a.ovr + a.pot) || a.id - b.id);
  const rounds = sport === "baseball" ? 5 : 2;
  const r = rng(mix(w.seed, w.day, 31));
  const take = (c: Club, p: Player) => {
    w.draft = w.draft.filter((x) => x.id !== p.id);
    p.years = 3;
    p.col = ageOf(p, w.day) >= 21;
    p.salary = Math.min(ROOKIE_CAP, p.salary);
    c.roster.push(p);
    if (c.owner) fx.push({ club: c.id, rev: 0, cost: Math.round(p.salary * 0.5), log: `📝 ${c.name}選進新人 ${p.name}。` });
  };
  const done = new Set<number>();
  if (sport === "baseball") {
    const calls = new Map<number, Club[]>();
    for (const c of order) {
      const pick = (c.wish ?? []).map((id) => w.draft.find((p) => p.id === id)).find(Boolean) ?? pool()[Math.floor(r() * 4)];
      if (pick) calls.set(pick.id, [...(calls.get(pick.id) ?? []), c]);
    }
    for (const [pid, who] of calls) {
      const p = w.draft.find((x) => x.id === pid)!;
      const win = who[Math.floor(r() * who.length)]!;
      if (who.length > 1) news(w, sport, `${p.name}獲 ${who.length} 隊第一指名，抽籤由${win.name}拿下。`, who.map((c) => c.id), who.some((c) => c.owner));
      take(win, p);
      done.add(win.id);
    }
  }
  for (let round = 0; round < rounds; round++) {
    for (const c of order) {
      if (round === 0 && done.has(c.id)) continue;
      if (supportCount(c) >= SPORT_RULE.rosterMax[sport]) continue;
      if (c.owner && round > 0 && !(c.wish ?? []).length && round > 2) continue;
      const p = (c.wish ?? []).map((id) => w.draft.find((x) => x.id === id)).find(Boolean) ?? pool()[0];
      if (p) take(c, p);
    }
  }
  if (sport === "baseball")
    for (const c of order) {
      for (let i = 0; i < 2; i++) {
        const p = (c.wish ?? []).map((id) => w.draft.find((x) => x.id === id)).find(Boolean) ?? pool()[0];
        if (!p) break;
        w.draft = w.draft.filter((x) => x.id !== p.id);
        c.roster.push({ ...p, dev: true, years: 3, salary: vScale(200_000) });
        if (c.owner) fx.push({ club: c.id, rev: 0, cost: vScale(100_000), log: `🌱 ${c.name}育成選秀指名 ${p.name}。` });
      }
    }
  w.draft = [];
  for (const c of order) delete c.wish;
}

function seasonTurn(w: SportsWorld, sport: Sport, fx: Effect[]): void {
  // 租借期滿歸隊（在外面有上場，成長照算）
  for (const c of w.clubs.filter((x) => x.sport === sport)) {
    for (const p of c.roster.filter((x) => x.loanFrom !== undefined)) {
      const home = clubOf(w, p.loanFrom!);
      if (!home) continue;
      c.roster = c.roster.filter((x) => x !== p);
      const { loanFrom: _gone, ...back } = p;
      home.roster.push({ ...back, apps: Math.max(back.apps ?? 0, 20), farm: false });
    }
  }
  for (const c of w.clubs.filter((x) => x.sport === sport && x.owner)) {
    c.books ??= { cur: 0, past: [] };
    c.books.past = [...c.books.past, c.books.cur].slice(-3);
    c.books.cur = 0;
    if (c.naming && --c.naming.until <= 0) delete c.naming;
  }
  refreshManagers(w, sport);
  npcInvest(w, sport);
  // 季末人氣往「級別＋戰績」應有的水準靠三成
  for (const c of w.clubs.filter((x) => x.sport === sport)) {
    const played = c.st.w + c.st.l + c.st.d;
    if (!played) continue;
    const base = sport === "baseball" ? 50 : [0, 60, 45, 32, 22][c.tier]!;
    const target = base + ((c.st.w + c.st.d / 2) / played - 0.5) * 60;
    c.fame = Math.max(5, Math.min(100, c.fame + (target - c.fame) * 0.3));
  }
  for (const c of w.clubs.filter((x) => x.sport === sport)) {
    const keep: Player[] = [];
    for (const p of c.roster) {
      growSeason(sport, p, w.day, w.seed, c.fac.training ?? 0, c.fac.medical ?? 0);
      if (retires(sport, p, w.day, w.seed)) {
        if (c.owner) news(w, sport, `${c.name}的${p.name}（${ageOf(p, w.day)} 歲）宣布引退。`, [c.id]);
        continue;
      }
      p.years -= 1;
      // 職棒每年契約更改：球隊越紅，全隊年薪跟著漲
      if (c.owner && sport === "baseball" && !p.dev && p.years > 0) p.salary = Math.max(Math.round(p.salary * 0.85), salaryFor(c, p.ovr));
      if (p.years > 0) {
        keep.push(p);
        continue;
      }
      const fair = salaryFor(c, p.ovr);
      if (c.owner) {
        const roll = rng(mix(w.seed, p.id, w.day, 3))();
        if (sport === "baseball" && p.service >= FA_OVERSEAS && p.ovr >= 75 && roll < 0.2) {
          news(w, sport, `${p.name}行使海外 FA，離開${c.name}挑戰海外球界。`, [c.id], true);
          fx.push({ club: c.id, rev: 0, cost: 0, log: `✈️ ${p.name}行使海外 FA 離隊。` });
          continue;
        }
        const leaves = sport === "soccer" ? (p.grudge ?? 0) >= 60 : p.service >= faYears(p) && ((p.grudge ?? 0) >= 30 || roll < 0.35);
        if (leaves && !p.dev) {
          news(w, sport, `${p.name}${sport === "baseball" ? "宣告行使 FA" : "約滿離開"}（${c.name}）。`, [c.id], true);
          fx.push({ club: c.id, rev: 0, cost: 0, log: `👋 ${p.name}${sport === "baseball" ? "宣告 FA" : "約滿離隊"}。` });
          w.free.push({ ...p, grudge: 0, years: 0, fa: c.id });
          continue;
        }
        // 沒先續約的：自動照行情延 1 季
        p.years = 1;
        p.salary = fair;
        keep.push(p);
      } else if (p.ovr >= (sport === "baseball" ? 45 : scLevel[c.tier]! - 10) && mix(w.seed, p.id, w.day) % 10 < 8) {
        p.years = 1 + (mix(p.id, w.day) % 3);
        p.salary = fair;
        keep.push(p);
      } else w.free.push({ ...p, salary: fair, years: 0 });
    }
    c.roster = keep;
  }
  // 名單外的人也老一歲，太老或沒人要的離開
  w.free = w.free.filter((p) => ageOf(p, w.day) < 37).sort((a, b) => b.ovr - a.ovr).slice(0, 160);
  // 外籍新援
  const next = nid(w);
  for (let i = 0; i < 12; i++) w.free.push(genPlayer(sport, next(), w.seed, w.day, sport === "baseball" ? 62 : 55, { foreign: true }));
  if (sport === "baseball") news(w, sport, "戰力外與自由球員名單公布。", []);
}

const isSportPlayer = (p: Player, sport: Sport) => (sport === "baseball" ? "投捕一二三游外" : "門衛中鋒").includes(p.pos);

/** NPC 球隊的補強期：每季幾隊加碼投資（練習場、看台），聯盟強弱會換人 */
function npcInvest(w: SportsWorld, sport: Sport): void {
  const npc = w.clubs.filter((c) => c.sport === sport && !c.owner).sort((a, b) => mix(w.seed, w.day, a.id, 5) - mix(w.seed, w.day, b.id, 5));
  npc.slice(0, sport === "baseball" ? 3 : 12).forEach((c) => {
    c.fac.training = Math.min(5, (c.fac.training ?? 0) + 1);
    c.fac.seats = Math.min(5, (c.fac.seats ?? 0) + (mix(w.seed, c.id, w.day) % 2));
    c.drive = w.day + 360;
  });
}

/** NPC 每月上自由市場搶人：最弱的守位有明顯更好的就簽下（補強期的球隊一定出手、一次兩位） */
export function npcShop(w: SportsWorld): void {
  const npc = w.clubs.filter((c) => !c.owner).sort((a, b) => mix(w.seed, w.day, a.id, 6) - mix(w.seed, w.day, b.id, 6));
  for (const c of npc) {
    const keen = (c.drive ?? 0) > w.day;
    if (!keen && mix(w.seed, c.id, w.day, 7) % 100 >= 20) continue;
    for (let k = 0; k < (keen ? 2 : 1); k++) {
      const weak = [...c.roster].filter((p) => p.loanFrom === undefined).sort((a, b) => a.ovr - b.ovr)[0];
      if (!weak) break;
      // 級別越低的球隊請得起的人越有限
      const cap = c.sport === "soccer" ? scLevel[c.tier]! + 18 : 99;
      const best = w.free.filter((p) => isSportPlayer(p, c.sport) && p.pos === weak.pos && p.ovr > weak.ovr + 4 && p.ovr <= cap).sort((a, b) => b.ovr - a.ovr)[0];
      if (!best) break;
      w.free = w.free.filter((p) => p !== best);
      const { fa: _fa, ...rest } = best;
      c.roster = [...c.roster.filter((p) => p !== weak), { ...rest, years: 2, grudge: 0, salary: salaryFor(c, best.ovr) }];
      w.free.push({ ...weak, years: 0 });
    }
  }
}

function fillNpc(w: SportsWorld, sport: Sport): void {
  const next = nid(w);
  const size = sport === "baseball" ? 28 : 22;
  for (const c of w.clubs.filter((x) => x.sport === sport && !x.owner)) {
    c.roster.sort((a, b) => b.ovr - a.ovr);
    c.roster = c.roster.slice(0, size + 4);
    const need = sport === "baseball" ? { 投: 12, 捕: 3, 一: 2, 二: 2, 三: 2, 游: 2, 外: 5 } : { 門: 3, 衛: 7, 中: 7, 鋒: 5 };
    for (const [pos, n] of Object.entries(need)) {
      let have = c.roster.filter((p) => p.pos === pos).length;
      while (have++ < n) {
        const p = genPlayer(sport, next(), w.seed, w.day, sport === "baseball" ? bbLevel - 6 : scLevel[c.tier]! - 6, { pos });
        c.roster.push(p);
      }
    }
  }
  // 玩家球隊人數不足時，青訓／育成升上來補到下限（不會自動花錢簽人）
  for (const c of w.clubs.filter((x) => x.sport === sport && x.owner)) {
    let k = 0;
    while (c.roster.length < SPORT_RULE.rosterMin[sport]) {
      const pos = (sport === "baseball" ? ["投", "捕", "外"] : ["衛", "中", "鋒", "門"])[k++ % (sport === "baseball" ? 3 : 4)]!;
      c.roster.push(genPlayer(sport, next(), w.seed, w.day, sport === "baseball" ? bbLevel - 10 : scLevel[c.tier]! - 6, { pos, age: 18, foreign: false }));
    }
  }
  w.free = w.free.filter((p) => isSportPlayer(p, sport) || isSportPlayer(p, sport === "baseball" ? "soccer" : "baseball"));
}

/** 舊存檔或新聯賽沒有監督市場時補上 */
export function ensureManagers(w: SportsWorld): void {
  if (!w.managers) for (const s of ["baseball", "soccer"] as const) refreshManagers(w, s);
}

function refreshManagers(w: SportsWorld, sport: Sport): void {
  const next = nid(w);
  w.managers = [...(w.managers ?? []).filter((x) => x.sport !== sport), ...Array.from({ length: 8 }, () => genManager(sport, next(), w.seed))];
}

/** 每月：近況、不滿、要求交易、偶發的紀律問題 */
function monthly(w: SportsWorld, c: Club, fx: Effect[]): void {
  const top = [...c.roster].sort((a, b) => b.ovr - a.ovr).slice(0, c.sport === "baseball" ? 31 : 18);
  for (const p of c.roster) {
    const before = p.grudge ?? 0;
    const under = !p.dev && p.salary < salaryOf(c.sport, p.ovr) * 0.8;
    const bench = ageOf(p, w.day) >= 23 && (!top.includes(p) || p.farm || p.dev);
    p.grudge = Math.max(0, Math.min(100, before + (under ? 8 : -3) + (bench ? 4 : 0)));
    p.form = (mix(w.seed, p.id, w.day) % 9) - 4;
    if (before < 80 && p.grudge >= 80) {
      news(w, c.sport, `${p.name}向${c.name}要求交易。`, [c.id], true);
      fx.push({ club: c.id, rev: 0, cost: 0, log: `😠 ${p.name}要求交易。` });
    }
  }
  if (c.roster.length && mix(w.seed, c.id, w.day, 13) % 100 < 4) {
    const p = c.roster[mix(w.seed, w.day, c.id) % c.roster.length]!;
    p.hurt = w.day + 14;
    c.fame = Math.max(5, c.fame - 5);
    news(w, c.sport, `${c.name}的${p.name}爆出紀律問題，停賽兩週。`, [c.id], true);
    fx.push({ club: c.id, rev: 0, cost: 0, log: `⚠️ ${p.name}紀律問題停賽，球團形象受損。`, scandal: true });
  }
}

/** 玩家球隊每天：收支、不滿累積 */
function ownedDay(w: SportsWorld, fx: Effect[]): void {
  for (const c of w.clubs) {
    if (!c.owner) continue;
    const media = Math.round(mediaPerDay(c) * (c.syn?.talent ? 1.03 : 1));
    fx.push({ club: c.id, rev: media + Math.round((c.naming?.annual ?? 0) / 365), cost: wagesPerDay(c) + upkeepPerDay(c) });
    if (ymdOfDay(w.day).d === 1) monthly(w, c, fx);
  }
}

/** 推進到指定日期（一次最多補 400 天） */
export function advance(w: SportsWorld, day: number): Effect[] {
  const fx: Effect[] = [];
  if (day - w.day > 400) w.day = day - 400;
  w.eventPrefs = [];
  ensureManagers(w);
  restock(w);
  while (w.day < day) {
    w.day++;
    w.today = [];
    const from = fx.length;
    baseballDay(w, fx);
    soccerDay(w, fx);
    ownedDay(w, fx);
    // 每月 10 日，玩家有機會先出手
    if (ymdOfDay(w.day).d === 10) npcShop(w);
    for (const f of w.friendlies.filter((x) => x.accepted && x.day <= w.day)) {
      const a = clubOf(w, f.a);
      const b = clubOf(w, f.b);
      if (a && b) playMatch(w, a, b, "友誼賽", fx, { gateSplit: true });
    }
    w.friendlies = w.friendlies.filter((x) => !(x.accepted && x.day <= w.day) && w.day - x.day < 10);
    w.offers = w.offers.filter((o) => w.day - o.day < 7);
    // 記帳（執照的財務審查用）
    for (const e of fx.slice(from)) {
      const c = clubOf(w, e.club);
      if (c?.owner) (c.books ??= { cur: 0, past: [] }).cur += e.rev - e.cost;
    }
  }
  return fx;
}

// ───────── 玩家動作 ─────────
export const inBbWindow = (day: number): boolean => SPORT_RULE.bbWindow.includes(ymdOfDay(day).m);
export const clubStrength = (c: Club): number => {
  const top = [...c.roster].sort((a, b) => b.ovr - a.ovr).slice(0, c.sport === "baseball" ? 20 : 14);
  return Math.round(top.reduce((n, p) => n + p.ovr, 0) / Math.max(1, top.length));
};
/** 收購價：戰力與名氣越高越貴 */
export const bbPriceOf = (c: Club): number => Math.round(SPORT_RULE.bbPrice * Math.max(0.8, Math.min(1.3, 0.8 + (clubStrength(c) - 52) / 40 + (c.fame - 40) / 300)));

export function claimClub(w: SportsWorld, clubId: number, owner: Owner, name: string, pref: string): string | null {
  const c = clubOf(w, clubId);
  if (!c || c.sport !== "baseball") return "沒有這支球團";
  if (c.owner) return "這支球團已經有玩家經營";
  if (clubByOwner(w, owner, "baseball")) return "你們已經有一支棒球隊了";
  if (w.clubs.some((x) => x !== c && x.name === name)) return "已經有同名的球隊";
  const old = c.name;
  c.owner = owner;
  c.name = name;
  c.pref = pref;
  c.books = { cur: 0, past: [] };
  c.seasonTicket = true;
  news(w, "baseball", `${old}由新母公司接手，改名為「${name}」，本據地${pref}。`, [c.id], true);
  return null;
}

/** 新設足球俱樂部：取代全國聯賽裡最弱的 NPC 隊 */
export function createClub(w: SportsWorld, owner: Owner, name: string, pref: string): string | null {
  if (clubByOwner(w, owner, "soccer")) return "你們已經有一支足球俱樂部了";
  if (w.clubs.some((x) => x.name === name)) return "已經有同名的球隊";
  const out = table(w, "soccer", 4).reverse().find((c) => !c.owner);
  if (!out) return "全國聯賽沒有空位了";
  const next = nid(w);
  out.owner = owner;
  out.books = { cur: 0, past: [] };
  out.seasonTicket = true;
  out.name = name;
  out.pref = pref;
  out.fame = 8;
  out.fac = {};
  out.titles = [];
  out.roster = genRoster("soccer", next, mix(w.seed, out.id, w.day), w.day, scLevel[4]!);
  w.sc.cup = w.sc.cup.filter((id) => id !== out.id);
  news(w, "soccer", `新俱樂部「${name}」在${pref}成立，從全國聯賽出發。`, [out.id], true);
  return null;
}

export interface ActionOut {
  error?: string;
  /** 要從事業扣的錢 */
  cost?: number;
}
export type SportsAction =
  | { op: "style"; style: string }
  | { op: "price"; price: number }
  | { op: "upgrade"; facility: FacilityId }
  | { op: "sign"; player: number }
  | { op: "release"; player: number }
  | { op: "renew"; player: number; years: number }
  | { op: "wish"; player: number }
  | { op: "offer"; club: number; player: number; fee: number; give?: number }
  | { op: "post"; player: number }
  | { op: "register"; player: number }
  | { op: "develop"; player: number }
  | { op: "farm"; player: number }
  | { op: "borrow"; club: number; player: number }
  | { op: "loanOut"; player: number }
  | { op: "promote"; player: number }
  | { op: "manager"; manager: number }
  | { op: "stadium"; to: Stadium }
  | { op: "naming" }
  | { op: "seasonTicket"; on: boolean }
  | { op: "shop"; slot: number; sub: string; category?: string }
  | { op: "brand"; slot: number; key?: string; brand?: string | null }
  | { op: "answer"; offer: number; yes: boolean }
  | { op: "friendly"; club: number }
  | { op: "friendlyAnswer"; club: number; yes: boolean };

export const signFee = (p: Player): number => Math.round(p.salary * 0.4);
export const releaseFee = (p: Player): number => Math.round(p.salary * 0.2);
export const transferValue = (sport: Sport, p: Player, day: number): number => Math.round(salaryOf(sport, p.ovr) * Math.max(0.5, (32 - ageOf(p, day)) / 4));

function move(w: SportsWorld, from: Club, to: Club, pid: number): Player {
  const p = from.roster.find((x) => x.id === pid)!;
  from.roster = from.roster.filter((x) => x.id !== pid);
  to.roster.push({ ...p, grudge: 0, years: Math.max(2, p.years) });
  news(w, to.sport, `${p.name}從${from.name}轉到${to.name}。`, [from.id, to.id], !!(from.owner && to.owner));
  return p;
}

/** cash＝事業現在的現金；回傳要扣的錢。賣人收的錢放進 fx */
export function act(w: SportsWorld, c: Club, a: SportsAction, cash: number, fx: Effect[], brands: (category: string) => NonNullable<KeibaShop["brand"]>[] = () => []): ActionOut {
  const sport = c.sport;
  const pay = (cost: number): ActionOut | null => (cash < cost ? { error: "事業資金不足" } : null);
  const windowOpen = () => (sport === "baseball" ? ymdOfDay(w.day).m * 100 + ymdOfDay(w.day).d <= 731 || w.bb.stage === "off" : [1, 6, 7, 8].includes(ymdOfDay(w.day).m));
  switch (a.op) {
    case "style":
      if (!(a.style in STYLES[sport])) return { error: "沒有這種方針" };
      c.style = a.style;
      return {};
    case "price":
      if (!(a.price >= 0.7 && a.price <= 1.5)) return { error: "票價倍率 0.7–1.5" };
      c.price = Math.round(a.price * 100) / 100;
      return {};
    case "upgrade": {
      const f = FACILITIES[a.facility];
      if (!f) return { error: "沒有這個設施" };
      const lv = c.fac[a.facility] ?? 0;
      if (lv >= f.max) return { error: "已經最高級" };
      if (a.facility === "academy" && sport !== "soccer") return { error: "青訓學院是足球俱樂部的設施" };
      if (a.facility === "box" && (c.stadium ?? "public") === "public") return { error: "要先拿到指定管理或自有球場" };
      if (a.facility === "roof" && c.stadium !== "own") return { error: "屋頂只能蓋在自有球場" };
      const cost = facilityCost(sport, a.facility, lv + 1);
      const no = pay(cost);
      if (no) return no;
      c.fac[a.facility] = lv + 1;
      return { cost };
    }
    case "sign": {
      const p = w.free.find((x) => x.id === a.player);
      if (!p || !isSportPlayer(p, sport)) return { error: "這位已經不在市場上" };
      if (supportCount(c) >= SPORT_RULE.rosterMax[sport]) return { error: "名單已滿" };
      if (sport === "soccer" && p.ovr > scLevel[c.tier]! + 22) return { error: `${p.name}不願意到${SC_TIER_NAME[c.tier]!}踢球` };
      // 宣告 FA 的要加倍簽約金，原球團拿補償
      const cost = signFee(p) * (p.fa !== undefined && p.fa !== c.id ? 2 : 1);
      const no = pay(cost);
      if (no) return no;
      const old = p.fa !== undefined ? clubOf(w, p.fa) : undefined;
      if (old?.owner && old !== c) fx.push({ club: old.id, rev: Math.round(p.salary * 0.5), cost: 0, log: `💴 ${p.name}轉到${c.name}，收到 FA 補償金。` });
      w.free = w.free.filter((x) => x.id !== p.id);
      const { fa: _fa, ...rest } = p;
      c.roster.push({ ...rest, years: 2, grudge: 0, salary: salaryFor(c, p.ovr) });
      news(w, sport, `${c.name}簽下${p.name}。`, [c.id]);
      return { cost };
    }
    case "release": {
      const p = c.roster.find((x) => x.id === a.player);
      if (!p) return { error: "名單裡沒有這位" };
      if (c.roster.length <= SPORT_RULE.rosterMin[sport]) return { error: `名單至少要 ${SPORT_RULE.rosterMin[sport]} 人` };
      const cost = releaseFee(p);
      const no = pay(cost);
      if (no) return no;
      c.roster = c.roster.filter((x) => x !== p);
      // 租借來的提早解約＝還給原俱樂部
      const home = p.loanFrom !== undefined ? clubOf(w, p.loanFrom) : undefined;
      if (home) {
        const { loanFrom: _gone, ...back } = p;
        home.roster.push(back);
      } else w.free.push({ ...p, years: 0 });
      return { cost };
    }
    case "renew": {
      const p = c.roster.find((x) => x.id === a.player);
      const years = Math.floor(a.years);
      if (!p || !(years >= 1 && years <= 4)) return { error: "續約年數 1–4" };
      if ((p.grudge ?? 0) >= 80) return { error: `${p.name}不願意談` };
      if (p.dev) return { error: "育成選手要先支配下登錄" };
      p.salary = Math.round(salaryFor(c, p.ovr) * (1 + 0.05 * (years - 1)));
      p.years = years;
      p.grudge = Math.max(0, (p.grudge ?? 0) - 30);
      return {};
    }
    case "wish": {
      if (!w.draft.some((p) => p.id === a.player)) return { error: "選秀名單上沒有這位" };
      const list = c.wish ?? [];
      c.wish = list.includes(a.player) ? list.filter((x) => x !== a.player) : [...list, a.player].slice(0, 5);
      return {};
    }
    case "offer": {
      const to = clubOf(w, a.club);
      const p = to?.roster.find((x) => x.id === a.player);
      if (!to || to === c || to.sport !== sport || !p) return { error: "找不到這位選手" };
      if (!windowOpen()) return { error: "現在不是可以轉隊的期間" };
      const give = a.give ? c.roster.find((x) => x.id === a.give) : undefined;
      if (a.give && !give) return { error: "要拿去換的人不在隊上" };
      if (p.loanFrom !== undefined || give?.loanFrom !== undefined) return { error: "租借中的選手不能交易" };
      if (!give && supportCount(c) >= SPORT_RULE.rosterMax[sport]) return { error: "名單已滿" };
      const fee = Math.round(a.fee);
      if (!(fee >= 0) || (!give && !fee)) return { error: "金額不對" };
      // 不能當成集團之間匯錢的管道
      if (fee > transferValue(sport, p, w.day) * 3) return { error: "金額超過行情三倍，聯盟不核准" };
      const pending = w.offers.filter((o) => o.from === c.id && o.player !== p.id).reduce((n, o) => n + o.fee, 0);
      const no = pay(fee + pending);
      if (no) return no;
      if (to.owner) {
        w.offers = [...w.offers.filter((o) => !(o.from === c.id && o.player === p.id)), { id: w.nextId++, from: c.id, to: to.id, player: p.id, fee, day: w.day, ...(give ? { give: give.id } : {}) }];
        fx.push({ club: to.id, rev: 0, cost: 0, log: `📨 ${c.name}出價想要 ${p.name}，到球隊辦公室回覆。` });
        return {};
      }
      const offered = fee + (give ? transferValue(sport, give, w.day) : 0);
      if (offered < transferValue(sport, p, w.day) * (give ? 1.1 : 1) || (!give && to.roster.length <= SPORT_RULE.rosterMin[sport])) return { error: `${to.name}拒絕了（這個條件不放人）` };
      move(w, to, c, p.id);
      if (give) move(w, c, to, give.id);
      return { cost: fee };
    }
    case "answer": {
      const o = w.offers.find((x) => x.id === a.offer && x.to === c.id);
      if (!o) return { error: "這份出價已經失效" };
      w.offers = w.offers.filter((x) => x !== o);
      const buyer = clubOf(w, o.from);
      if (!a.yes || !buyer) return {};
      if (!c.roster.some((p) => p.id === o.player)) return { error: "這位已經不在隊上" };
      if (c.roster.length <= SPORT_RULE.rosterMin[sport]) return { error: "名單太少，不能放人" };
      if (o.give !== undefined && !buyer.roster.some((p) => p.id === o.give)) return { error: "對方要換的人已經不在隊上" };
      if (o.give === undefined && supportCount(buyer) >= SPORT_RULE.rosterMax[sport]) return { error: "對方名單已滿" };
      move(w, c, buyer, o.player);
      if (o.give !== undefined) move(w, buyer, c, o.give);
      if (o.fee) fx.push({ club: c.id, rev: o.fee, cost: 0 }, { club: buyer.id, rev: 0, cost: o.fee });
      return {};
    }
    case "friendly": {
      const to = clubOf(w, a.club);
      if (!to?.owner || to === c || to.sport !== sport) return { error: "只能向別的玩家球隊下戰書" };
      if (w.friendlies.some((f) => f.a === c.id || f.b === c.id)) return { error: "已經有一場友誼賽在安排中" };
      w.friendlies.push({ a: c.id, b: to.id, day: w.day });
      fx.push({ club: to.id, rev: 0, cost: 0, log: `⚔️ ${c.name}向你們下戰書（友誼賽），到聯賽頁回覆。` });
      return {};
    }
    case "friendlyAnswer": {
      const f = w.friendlies.find((x) => x.a === a.club && x.b === c.id && !x.accepted);
      if (!f) return { error: "戰書已經失效" };
      if (a.yes) {
        f.accepted = true;
        f.day = w.day + 1;
      } else w.friendlies = w.friendlies.filter((x) => x !== f);
      return {};
    }
    case "post": {
      const p = c.roster.find((x) => x.id === a.player);
      const age = p ? ageOf(p, w.day) : 0;
      if (sport !== "baseball" || !p) return { error: "入札制度只有棒球" };
      if (!inBbWindow(w.day) || ymdOfDay(w.day).m === 1) return { error: "入札只在 11、12 月" };
      if (p.ovr < 68 || age > 31 || p.service < 3 || p.dev) return { error: "海外球團沒興趣（要實力 68 以上、年資 3 年、31 歲以下）" };
      if (c.roster.length <= SPORT_RULE.rosterMin[sport]) return { error: "名單太少" };
      const bid = Math.round(transferValue(sport, p, w.day) * (1.5 + rng(mix(w.seed, p.id, w.day, 61))() * 1.5));
      c.roster = c.roster.filter((x) => x !== p);
      c.fame = Math.max(5, c.fame - 2);
      news(w, sport, `${p.name}透過入札制度赴海外，${c.name}取得讓渡金。`, [c.id], true);
      fx.push({ club: c.id, rev: bid, cost: 0, log: `✈️ ${p.name}入札成立。` });
      return {};
    }
    case "register": {
      const p = c.roster.find((x) => x.id === a.player);
      if (!p?.dev) return { error: "這位不是育成選手" };
      if (supportCount(c) >= SPORT_RULE.rosterMax[sport]) return { error: "支配下 70 人已滿" };
      const cost = signFee({ ...p, salary: salaryFor(c, p.ovr) });
      const no = pay(cost);
      if (no) return no;
      delete p.dev;
      p.salary = salaryFor(c, p.ovr);
      news(w, sport, `${c.name}的${p.name}升上支配下。`, [c.id]);
      return { cost };
    }
    case "develop": {
      const p = c.roster.find((x) => x.id === a.player);
      if (sport !== "baseball" || !p || p.dev) return { error: "不能轉育成" };
      if (p.ovr >= 45 || p.service > 4) return { error: "只有年資淺、還沒站上一軍的能轉育成" };
      p.dev = true;
      p.salary = vScale(200_000);
      return {};
    }
    case "farm": {
      const p = c.roster.find((x) => x.id === a.player);
      if (!p) return { error: "名單裡沒有這位" };
      if (p.farm) delete p.farm;
      else p.farm = true;
      return {};
    }
    case "borrow": {
      const to = clubOf(w, a.club);
      const p = to?.roster.find((x) => x.id === a.player);
      if (sport !== "soccer" || !to || !p || to.owner || to === c || p.loanFrom !== undefined) return { error: "只能向 NPC 俱樂部借人" };
      if (!windowOpen()) return { error: "現在不是登錄窗口" };
      if (to.roster.length <= 18 || p.ovr > scLevel[c.tier]! + 18) return { error: `${to.name}不願意借` };
      const cost = Math.round(p.salary * 0.3);
      const no = pay(cost);
      if (no) return no;
      to.roster = to.roster.filter((x) => x !== p);
      c.roster.push({ ...p, loanFrom: to.id, years: 1, grudge: 0 });
      news(w, sport, `${p.name}從${to.name}租借到${c.name}。`, [c.id]);
      return { cost };
    }
    case "loanOut": {
      const p = c.roster.find((x) => x.id === a.player);
      if (sport !== "soccer" || !p || p.loanFrom !== undefined) return { error: "不能外借" };
      if (ageOf(p, w.day) > 23) return { error: "只外借 23 歲以下的年輕人" };
      if (c.roster.length <= SPORT_RULE.rosterMin[sport]) return { error: "名單太少" };
      const hosts = w.clubs.filter((x) => x.sport === "soccer" && !x.owner && x.tier === Math.min(4, c.tier + 1));
      const to = hosts[mix(w.seed, p.id, w.day) % hosts.length]!;
      c.roster = c.roster.filter((x) => x !== p);
      to.roster.push({ ...p, loanFrom: c.id });
      news(w, sport, `${p.name}外借到${to.name}累積上場。`, [c.id]);
      return {};
    }
    case "promote": {
      const p = c.youth?.find((x) => x.id === a.player);
      if (!p) return { error: "青年隊沒有這位" };
      if (supportCount(c) >= SPORT_RULE.rosterMax[sport]) return { error: "名單已滿" };
      c.youth = c.youth!.filter((x) => x !== p);
      c.roster.push({ ...p, years: 3, salary: Math.min(ROOKIE_CAP, salaryFor(c, p.ovr)) });
      news(w, sport, `${c.name}把青訓出身的${p.name}升上一隊。`, [c.id]);
      return {};
    }
    case "manager": {
      const m = w.managers?.find((x) => x.id === a.manager && x.sport === sport);
      if (!m) return { error: "這位監督已經不在市場上" };
      const no = pay(m.salary);
      if (no) return no;
      w.managers = w.managers!.filter((x) => x !== m);
      c.manager = m;
      news(w, sport, `${c.name}聘請${m.name}擔任監督。`, [c.id]);
      return { cost: m.salary };
    }
    case "stadium": {
      const order: Stadium[] = ["public", "designated", "own"];
      if (order.indexOf(a.to) <= order.indexOf(c.stadium ?? "public")) return { error: "只能往上升級球場" };
      const cost = stadiumCost(sport, a.to);
      const no = pay(cost);
      if (no) return no;
      c.stadium = a.to;
      news(w, sport, a.to === "own" ? `${c.name}的自有球場啟用。` : `${c.name}取得球場指定管理權。`, [c.id], true);
      return { cost };
    }
    case "naming": {
      if ((c.stadium ?? "public") === "public") return { error: "公營球場不能賣冠名權" };
      if (c.naming) return { error: "冠名合約還沒到期" };
      const sponsor = SPONSOR_NAMES[mix(w.seed, c.id, w.day) % SPONSOR_NAMES.length]!;
      c.naming = { sponsor, annual: namingAnnual(c), until: 3 };
      c.fame = Math.max(5, c.fame - 3);
      news(w, sport, `${c.name}球場冠名為「${sponsor}球場」。`, [c.id], true);
      return {};
    }
    case "seasonTicket":
      c.seasonTicket = !!a.on;
      return {};
    case "shop":
    case "brand": {
      const slot = Number(a.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= FOOD_SLOTS) return { error: "沒有這個櫃位" };
      const shops = c.shops ?? [];
      const cur = shops.find((x) => x.slot === slot);
      if (a.op === "brand") {
        if (!cur) return { error: "這個櫃位是空的" };
        if (!a.brand) {
          delete cur.brand;
          return {};
        }
        const own = brands(cur.category).find((b) => b.id === a.brand && b.key === a.key);
        if (!own) return { error: "沒有這個業態的自有品牌" };
        cur.brand = own;
        return {};
      }
      if (a.sub === "open") {
        if (cur) return { error: "這個櫃位已經有店了" };
        const category = String(a.category ?? "");
        if (!VENUE_FOODS.some((x) => x.id === category)) return { error: "攤位只能開餐飲店" };
        const cost = shopBuildCost();
        const no = pay(cost);
        if (no) return no;
        c.shops = [...shops, { slot, category, level: 1, mode: "lease", price: CATEGORY_BY_ID[category]!.refPrice, stock: 0, restock: true }];
        return { cost };
      }
      if (!cur) return { error: "這個櫃位是空的" };
      if (a.sub === "close") {
        c.shops = shops.filter((x) => x !== cur);
        fx.push({ club: c.id, rev: Math.round(shopBuildCost() * 0.3), cost: 0 });
        return {};
      }
      if (a.sub === "upgrade") {
        if (cur.level >= 3) return { error: "已經是最高級" };
        const cost = shopUpgradeCost(cur.level);
        const no = pay(cost);
        if (no) return no;
        cur.level = (cur.level + 1) as 2 | 3;
        return { cost };
      }
      return { error: "沒有這個動作" };
    }
    default:
      return { error: "沒有這個動作" };
  }
}

export const seasonDay = (y: number, m: number, d: number): number => dayOfYmd(y, m, d);
