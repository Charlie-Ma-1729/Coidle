// 藝人個人資料（性別、年齡、身高、聲線、個性）與試鏡角色的徵選條件。
// 性別與年齡層照名冊（profile.data.json：人設寫了他／她就照人設，其餘逐一看姓名判定）；其餘由藝人編號固定決定，不進存檔。
import data from "../talent/profile.data.json";

export type Gender = "f" | "m";
export const VOICES = ["清亮", "柔和", "高亢", "低沉", "沙啞", "少年聲"] as const;
export type Voice = (typeof VOICES)[number];
export const PERSONALITIES = ["開朗", "沉穩", "認真", "隨性", "害羞", "好勝", "幽默", "細膩"] as const;
export type Personality = (typeof PERSONALITIES)[number];
export interface TalentProfile {
  gender: Gender;
  age: number;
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

/** years＝簽約後過了幾個遊戲年 */
export function profileOf(id: string, years = 0): TalentProfile | undefined {
  const [area = "", no = ""] = id.split("-");
  const rows = DATA[area];
  const i = Number(no) - 1;
  const gender = rows?.g[i] as Gender | undefined;
  if (!rows || !gender) return undefined;
  const band = Number(rows.a[i]) * 10;
  const age = (band === 10 ? 15 + (hash(`${id}:age`) % 5) : band + (hash(`${id}:age`) % 10)) + years;
  const height = (gender === "f" ? 150 : 163) + (hash(`${id}:h1`) % 14) + (hash(`${id}:h2`) % 14) + (area === "model" ? 6 : 0);
  const fixed = { b: "少年聲", l: "低沉", h: "沙啞" }[rows.v[i]!] as Voice | undefined;
  return { gender, age, height, voice: fixed ?? pick(VOICES, `${id}:voice`), personality: pick(PERSONALITIES, `${id}:per`) };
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
export const profileText = (p: TalentProfile): string => `${genderName(p.gender)}・${p.age} 歲・${p.height}cm・${p.voice}・${p.personality}`;
export const castingText = (c: Casting): string =>
  [c.gender ? genderName(c.gender) : "不限性別", `${c.ageMin}–${c.ageMax} 歲`, c.voice, c.minHeight ? `${c.minHeight}cm 以上` : undefined, c.personality].filter(Boolean).join("・");
