// 藝人個人資料（性別、年齡、身高、聲線、個性）與試鏡角色的徵選條件。
// 性別與年齡層照名冊（profile.data.json：人設寫了他／她就照人設，其餘逐一看姓名判定）；其餘由藝人編號固定決定，不進存檔。
import data from "../talent/profile.data.json";
import { dayOfYmd, ymdOfDay } from "../calendar";

export type Gender = "f" | "m";
export const VOICES = ["清亮", "柔和", "高亢", "低沉", "沙啞", "少年聲"] as const;
export type Voice = (typeof VOICES)[number];
export const PERSONALITIES = ["開朗", "沉穩", "認真", "隨性", "害羞", "好勝", "幽默", "細膩"] as const;
export type Personality = (typeof PERSONALITIES)[number];
export interface TalentProfile {
  gender: Gender;
  age: number;
  /** 生日（月、日） */
  birthday: { m: number; d: number };
  height: number;
  voice: Voice;
  personality: Personality;
}
export interface Casting {
  /** 沒寫＝不限 */
  gender?: Gender;
  ageMin: number;
  ageMax: number;
  personality: Personality;
  voice?: Voice;
  minHeight?: number;
}

const DATA = data as Record<string, { g: string; a: string; v: string }>;
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 0x5bd1e995) >>> 0;
};
const pick = <T>(list: readonly T[], key: string): T => list[hash(key) % list.length]!;

/** 遊戲曆的起點：名冊上的年齡是這一天的年齡 */
const EPOCH = dayOfYmd(2027, 4, 1);
/** 各領域引退年齡的範圍 */
const RETIRE: Record<string, [number, number]> = { idol: [27, 33], model: [33, 45], band: [45, 65], singer: [55, 72], voice: [65, 80], comedian: [60, 75], stage: [60, 78], host: [62, 75] };
/** 引退前多久宣布（遊戲日） */
export const RETIRE_NOTICE = 180;

/** 之後補進來的新人（名冊外）：性別、出生年、聲線代碼 */
export interface ProfileSeed {
  g: Gender;
  born: number;
  v: string;
}
const extra = new Map<string, ProfileSeed>();
export const registerProfile = (id: string, seed: ProfileSeed): void => void extra.set(id, seed);

/** 生日（每人固定） */
const birthdayOf = (id: string): { m: number; d: number } => ({ m: 1 + (hash(`${id}:bm`) % 12), d: 1 + (hash(`${id}:bd`) % 28) });

function baseOf(id: string): { area: string; gender: Gender; born: number; voice: string } | undefined {
  const [area = "", no = ""] = id.split("-");
  const more = extra.get(id);
  if (more) return { area, gender: more.g, born: more.born, voice: more.v };
  const rows = DATA[area];
  const i = Number(no) - 1;
  const gender = rows?.g[i] as Gender | undefined;
  if (!rows || !gender) return undefined;
  const band = Number(rows.a[i]) * 10;
  const age = band === 10 ? 15 + (hash(`${id}:age`) % 5) : band + (hash(`${id}:age`) % 10);
  const b = birthdayOf(id);
  // 生日在 4/1 之後＝起點那天今年還沒過生日
  const notYet = b.m > 4 || (b.m === 4 && b.d > 1);
  return { area, gender, born: 2027 - age - (notYet ? 1 : 0), voice: rows.v[i]! };
}

/** 引退日（遊戲日序）：生日當天。起點時已超過範圍的人，至少再活躍幾年 */
export function retireDayOf(id: string): number {
  const p = baseOf(id);
  const range = p && RETIRE[p.area];
  if (!p || !range) return Number.POSITIVE_INFINITY;
  const b = birthdayOf(id);
  const start = 2027 - p.born - (b.m > 4 || (b.m === 4 && b.d > 1) ? 1 : 0);
  const at = Math.max(range[0] + (hash(`${id}:retire`) % (range[1] - range[0] + 1)), start + 3 + (hash(`${id}:retire2`) % 6));
  return dayOfYmd(p.born + at, b.m, b.d);
}

/** day＝遊戲日序；不給＝起點那天 */
export function profileOf(id: string, day: number = EPOCH): TalentProfile | undefined {
  const p = baseOf(id);
  if (!p) return undefined;
  const { area, gender } = p;
  const birthday = birthdayOf(id);
  const now = ymdOfDay(day);
  const age = now.y - p.born - (now.m < birthday.m || (now.m === birthday.m && now.d < birthday.d) ? 1 : 0);
  const height = (gender === "f" ? 150 : 163) + (hash(`${id}:h1`) % 14) + (hash(`${id}:h2`) % 14) + (area === "model" ? 6 : 0);
  const fixed = { b: "少年聲", l: "低沉", h: "沙啞" }[p.voice] as Voice | undefined;
  return { gender, age, birthday, height, voice: fixed ?? pick(VOICES, `${id}:voice`), personality: pick(PERSONALITIES, `${id}:per`) };
}

const AGES: Record<string, [number, number][]> = {
  idol: [[15, 22], [18, 29], [15, 29]],
  model: [[15, 24], [20, 34], [30, 59]],
  default: [[15, 29], [20, 39], [30, 59], [18, 49]],
};
const VOICE_AREAS = new Set(["singer", "voice", "idol", "band", "stage", "host"]);

/** 這個月這個角色要找什麼人：全業界看到的一樣 */
export function castingOf(jobId: string, area: string, day: number): Casting {
  const key = `${jobId}:${Math.floor(day / 30)}`;
  const [ageMin, ageMax] = pick(AGES[area] ?? AGES.default!, `${key}:age`);
  const r = hash(`${key}:gender`) % 10;
  const gender: Gender | undefined = r < 4 ? "f" : r < 8 ? "m" : undefined;
  const c: Casting = { ageMin, ageMax, personality: pick(PERSONALITIES, `${key}:per`) };
  if (gender) c.gender = gender;
  if (VOICE_AREAS.has(area)) c.voice = pick(VOICES, `${key}:voice`);
  if (area === "model") c.minHeight = gender === "m" ? 178 : 165;
  return c;
}

export interface CastFit {
  /** 性別不符＝不能投 */
  blocked?: string;
  /** 合格率倍率 */
  odds: number;
  /** 成品品質加減 */
  q: number;
  hits: string[];
  misses: string[];
}
export function castFit(p: TalentProfile | undefined, c: Casting): CastFit {
  const out: CastFit = { odds: 1, q: 0, hits: [], misses: [] };
  if (!p) return out;
  // 少年聲可以反串男性角色
  if (c.gender && c.gender !== p.gender && !(c.gender === "m" && p.voice === "少年聲")) out.blocked = `這次的角色徵${c.gender === "f" ? "女" : "男"}性`;
  let score = 0;
  const mark = (ok: boolean, label: string, plus: number, minus: number) => {
    score += ok ? plus : -minus;
    (ok ? out.hits : out.misses).push(label);
  };
  mark(p.age >= c.ageMin && p.age <= c.ageMax, "年齡", 0.5, 1);
  if (c.voice) mark(p.voice === c.voice, "聲線", 1.5, 0.3);
  if (c.minHeight) mark(p.height >= c.minHeight, "身高", 1, 0.8);
  mark(p.personality === c.personality, "個性", 1, 0);
  out.odds = Math.min(1.45, Math.max(0.6, 1 + 0.15 * score));
  out.q = Math.round(score * 30) / 1000;
  return out;
}

export const genderName = (g: Gender): string => (g === "f" ? "女" : "男");
export const profileText = (p: TalentProfile): string => `${genderName(p.gender)}・${p.age} 歲（生日 ${p.birthday.m}/${p.birthday.d}）・${p.height}cm・${p.voice}・${p.personality}`;
export const castingText = (c: Casting): string =>
  [c.gender ? genderName(c.gender) : "不限性別", `${c.ageMin}–${c.ageMax} 歲`, c.voice, c.minHeight ? `${c.minHeight}cm 以上` : undefined, c.personality].filter(Boolean).join("・");
