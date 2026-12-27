// 藝人名冊的執行期查詢：從 roster.data.json 取人、徵選抽人、決定初始數值。不從 shared 的 index 匯出（檔案大，
// server 與 client 的藝人畫面各自用相對路徑 import，client 走動態載入）。名冊只有「這個人是誰」，數值全由這裡決定且決定性。
import { askOf, tHash, tStrHash, troupeBalance, SPECIALTIES, TALENT, type Specialty, type TalentCand } from "../deep/talentRules";
import data from "./roster.data.json";
import { registerProfile, retireDayOf, RETIRE_NOTICE, type Gender } from "../deep/talentProfile";
import { TALENT_AREA_SPEC, type RosterFile, type Talent, type TalentGroup } from "./rosterSpec";

const ROSTER = data as unknown as RosterFile;
/** 聲優以動畫、遊戲為大宗：名冊裡一半以上的旁白／外語配音改成主角系或遊戲配音（依 id 決定，名字與人設不變） */
const reweigh = (t: Talent): Talent => {
  if (t.area !== "voice" || tStrHash(t.id) % 3 === 0) return t;
  const traits = [...new Set(t.traits.map((x) => (x === "narrator" ? "lead" : x === "dubbing" ? "gamevo" : x)))];
  return { ...t, traits };
};
export const TALENT_BY_ID: Record<string, Talent> = Object.fromEntries(ROSTER.talents.map((t) => [t.id, reweigh(t)]));
export const talentById = (id: string): Talent | undefined => TALENT_BY_ID[id];
export const GROUP_BY_ID: Record<string, TalentGroup> = Object.fromEntries(ROSTER.groups.map((g) => [g.id, g]));
export const groupById = (id: string): TalentGroup | undefined => GROUP_BY_ID[id];
export const groupPoolOf = (area: "idol" | "band"): TalentGroup[] => ROSTER.groups.filter((g) => g.area === area);
/** 團體的編成平衡（成員名冊特質） */
export const balanceOf = (area: "idol" | "band", ids: string[]): number => troupeBalance(area, ids.map((id) => TALENT_BY_ID[id]?.traits ?? []));
/** 下一個沒被用過的團名（決定性：種子與已有團體數） */
export function nextGroupId(area: "idol" | "band", used: ReadonlySet<string>, seed: number, seq: number): string | undefined {
  const free = groupPoolOf(area).filter((g) => !used.has(g.id));
  return free.length ? free[tHash(seed ^ seq, 4242 + seq) % free.length]!.id : undefined;
}
export const poolOf = (area: Specialty): Talent[] => [...ROSTER.talents.filter((t) => t.area === area), ...[...newcomers.values()].filter((t) => t.area === area && !t.hidden).map((t) => TALENT_BY_ID[t.id]!)];

/** 名冊之外、之後補進來的新人（伺服器存資料庫，畫面開藝人事務所時抓） */
export interface Newcomer extends Talent {
  gender: Gender;
  /** 出生年（遊戲曆） */
  born: number;
  /** 管理員下架：不再出現在徵選，已簽的照舊 */
  hidden?: boolean;
}
const newcomers = new Map<string, Newcomer>();
export function registerNewcomers(list: readonly Newcomer[]): void {
  for (const n of list) {
    const { gender, born, hidden: _hidden, ...talent } = n;
    newcomers.set(n.id, n);
    TALENT_BY_ID[n.id] = talent;
    const v = talent.traits.includes("boyish") ? "b" : talent.traits.includes("mature") ? "l" : talent.traits.some((x) => x === "husky" || x === "screamer") ? "h" : "-";
    registerProfile(n.id, { g: gender, born, v });
  }
}
/** 這天還能被簽的人（沒引退、也沒快引退） */
export const activeAt = (id: string, day: number): boolean => retireDayOf(id) - day > RETIRE_NOTICE;
/** 特質的繁中標籤（畫面用） */
export const traitLabels = (t: Talent): string[] => t.traits.map((id) => TALENT_AREA_SPEC[t.area].tags.find((x) => x.id === id)?.label ?? id);

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
/** 徵選等級：人氣、素質、實力的範圍（再依特質與年代微調） */
const TIER = {
  // 公開徵選＝素人（素質好壞差很多）；星探＝上過養成所、有底子；挖角＝業界現役
  1: { pop: [0, 3], skill: [4, 22], pot: [30, 95] },
  2: { pop: [1, 10], skill: [28, 46], pot: [40, 90] },
  3: { pop: [30, 58], skill: [52, 80], pot: [45, 90] },
} as const;
const AGE_POP: Record<string, number> = { "10s": -6, "20s": 0, "30s": 3, "40s": 5, "50s": 6 };
const AGE_POT: Record<string, number> = { "10s": 6, "20s": 2, "30s": -2, "40s": -6, "50s": -9 };

/** 簽約金（人氣越高、素質越好越貴） */
export { askOf };

/** 素人看不出素質，簽約金低；挖角要付移籍金 */
const askFor = (pop: number, pot: number, tier: 1 | 2 | 3): number => (tier === 1 ? askOf(pop, 40) : tier === 3 ? askOf(pop, pot) * TALENT.poachAsk : askOf(pop, pot));

/** 一位候選人的數值：同一個人、同一等級永遠一樣（不隨日期變），所以簽約前後看到的是同一個人 */
export function candOf(id: string, tier: 1 | 2 | 3): TalentCand | undefined {
  const t = TALENT_BY_ID[id];
  if (!t || !(SPECIALTIES as readonly string[]).includes(t.area)) return undefined;
  const u = (k: number): number => tHash(tStrHash(id), k * 977 + tier) / 4294967296;
  const R = TIER[tier];
  let pop = R.pop[0] + u(1) * (R.pop[1] - R.pop[0]) + (AGE_POP[t.ageBand] ?? 0);
  let skill = R.skill[0] + u(2) * (R.skill[1] - R.skill[0]);
  let pot = R.pot[0] + u(3) * (R.pot[1] - R.pot[0]) + (AGE_POT[t.ageBand] ?? 0);
  if (t.traits.includes("veteran")) {
    pop += 12;
    pot -= 8;
    skill += 6;
  }
  if (t.traits.includes("viral")) {
    pop += 8;
    skill -= 6;
  }
  if (t.traits.includes("center") || t.traits.includes("visual")) pop += 4;
  if (t.traits.includes("technical") || t.traits.includes("composer")) skill += 4;
  if (t.traits.includes("live") || t.traits.includes("powerhouse") || t.traits.includes("multivoice") || t.traits.includes("lead")) skill += 4;
  if (tier === 1) {
    pop = Math.min(pop, 4);
    skill = Math.min(skill, 24);
  }
  pop = clamp(Math.round(pop), 0, 80);
  pot = clamp(Math.round(pot), 30, 98);
  skill = clamp(Math.round(skill), 3, 90);
  return { id, area: t.area as Specialty, tier, pop, skill, pot, ask: askFor(pop, pot, tier) };
}

/** 徵選：從專攻領域抽 count 位（排除已簽約與目前候選），決定性（seed、日期、流水號） */
export function drawCands(area: Specialty, tier: 1 | 2 | 3, seed: number, day: number, seq: number, taken: ReadonlySet<string>, count: number = TALENT.candCount, alumni = 0): TalentCand[] {
  const ids = poolOf(area)
    .map((t) => t.id)
    .filter((id) => !taken.has(id) && activeAt(id, day));
  const out: TalentCand[] = [];
  const used = new Set<number>();
  for (let k = 0; out.length < count && k < count * 20 && ids.length > used.size; k++) {
    const idx = tHash(seed ^ (day * 131 + seq * 7919), k + tier * 97) % ids.length;
    if (used.has(idx)) continue;
    used.add(idx);
    const c = candOf(ids[idx]!, tier);
    if (c) {
      if (alumni > 0) {
        c.pop = Math.min(80, c.pop + Math.min(10, 2 * alumni)); // 畢業生的口碑
        c.ask = askFor(c.pop, c.pot, tier);
      }
      out.push(c);
    }
  }
  return out;
}
