// 新人藝人：某個領域可簽的人太少（大家陸續引退）時，用 AI 生成一批新人補進名冊。
// 性別、年齡、特質、姓名風格由程式決定，模型只給姓名、讀音與一句人設；程式檢查＋AI 自審後上線，管理指令可下架。
import { ymdOfDay } from "@coidle/shared";
import type { Repo } from "../db/repo";
import type { ChatMessage } from "../ai/openrouter";
import { checkText, textSimilarity } from "../ai/validate";
import { realNameHit } from "../ai/realPeople";
import { activeAt, poolOf, registerNewcomers, TALENT_BY_ID, type Newcomer } from "../../../shared/src/game/talent/pool";
import { TALENT_AREAS, TALENT_AREA_SPEC, TALENT_TRAIT_CONFLICTS, type TalentArea } from "../../../shared/src/game/talent/rosterSpec";

/** 某領域可簽的人少於這個數就補；一次補這麼多 */
export const NEWCOMER = { floor: 80, batch: 10, everyMs: 24 * 3_600_000 };

export const newcomerList = (repo: Repo): Newcomer[] => repo.talentNewcomers().map((r) => ({ ...(JSON.parse(r.data) as Newcomer), hidden: !!r.hidden }));

export interface Asker {
  ask(purpose: string, messages: ChatMessage[], maxTokens: number): Promise<unknown | null>;
}

interface Slot {
  gender: "f" | "m";
  age: number;
  style: "jp" | "west";
  traits: string[];
}

const SYSTEM = `你是日本娛樂圈的人物設定編輯，替一款繁體中文的經營遊戲設計「虛構新人藝人」。
鐵則：姓名完全虛構，不可以和任何真實藝人、運動員、政治人物、歷史名人、知名作品角色相同或太像；不寫任何真實作品、品牌、公司。
人設是一句話（不超過 40 字），寫風格、特點或反差魅力；不寫年齡、出身地、數字、排名；內容健康。
日式姓名用漢字 3–5 字並附平假名讀音（姓與名之間一個半形空格）；西洋姓名用中文音譯、名與姓以「·」分隔、不附讀音。只輸出 JSON。`;

const RE_JP = /^(?=.*[一-鿿])[一-鿿々〆ヶぁ-ゖ]{3,6}$/;
const RE_KANA = /^[ぁ-ゖー]{1,6} [ぁ-ゖー]{1,6}$/;
const RE_WEST = /^[一-鿿]{1,5}(?:·[一-鿿]{1,5}){1,2}$/;
const HOMES = ["東京都", "大阪府", "神奈川縣", "愛知縣", "福岡縣", "北海道", "兵庫縣", "埼玉縣", "京都府", "宮城縣", "廣島縣", "沖繩縣"];
const WEST_HOMES = ["紐約", "倫敦", "巴黎", "雪梨", "多倫多", "聖保羅"];

/** 回傳拒收原因；null＝通過 */
export function checkNewcomer(slot: Pick<Slot, "style" | "gender">, raw: { name?: unknown; kana?: unknown; persona?: unknown }, taken: readonly { name: string; persona: string }[]): string | null {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const persona = typeof raw.persona === "string" ? raw.persona.trim() : "";
  const kana = typeof raw.kana === "string" ? raw.kana.trim() : "";
  if (slot.style === "jp" ? !RE_JP.test(name) || !RE_KANA.test(kana) : !RE_WEST.test(name)) return "姓名格式不符";
  if (realNameHit(name) || realNameHit(persona)) return "撞到真實人物";
  if ([...persona].length < 10 || [...persona].length > 40 || /[0-9０-９]|歲/.test(persona)) return "人設長度或用詞不符";
  if (checkText(persona, { min: 10, max: 80, allowPlaces: true })) return "人設用詞不符";
  if (persona.includes(slot.gender === "f" ? "他" : "她")) return "人設性別不符";
  const norm = (s: string) => s.replace(/[\s·]/g, "").toLowerCase();
  if (taken.some((t) => norm(t.name) === norm(name))) return "姓名重複";
  if (taken.some((t) => textSimilarity(persona, t.persona) >= 0.45)) return "人設太像";
  return null;
}

function slotsFor(area: TalentArea, seed: number): Slot[] {
  let a = seed >>> 0;
  const r = () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
  const tags = TALENT_AREA_SPEC[area].tags.map((t) => t.id).filter((t) => t !== "veteran" && t !== "latebloomer");
  const conflicts = TALENT_TRAIT_CONFLICTS[area] ?? [];
  return Array.from({ length: NEWCOMER.batch }, () => {
    const traits: string[] = [];
    for (let k = 0; traits.length < 2 && k < 40; k++) {
      const t = tags[Math.floor(r() * tags.length)]!;
      if (!traits.includes(t) && !traits.some((x) => conflicts.some((g) => g.includes(x) && g.includes(t)))) traits.push(t);
    }
    return { gender: r() < 0.5 ? "f" : "m", age: 16 + Math.floor(r() * 7), style: r() < 0.85 ? "jp" : "west", traits };
  });
}

export class TalentNewcomerService {
  private busy = false;
  private lastTry = 0;
  constructor(
    private readonly repo: Repo,
    private readonly ai: Asker,
    /** 伺服器遊戲時鐘的今天 */
    private readonly today: () => number,
    private readonly now: () => number = Date.now,
  ) {}

  load(): void {
    registerNewcomers(newcomerList(this.repo));
  }

  /** 今天（遊戲曆）可簽人數不夠的第一個領域 */
  short(): TalentArea | undefined {
    const day = this.today();
    return TALENT_AREAS.find((a) => poolOf(a).filter((t) => activeAt(t.id, day)).length < NEWCOMER.floor);
  }

  /** 回傳這次補了幾位 */
  async tick(): Promise<number> {
    this.load();
    if (this.busy || this.now() - this.lastTry < NEWCOMER.everyMs) return 0;
    const area = this.short();
    if (!area) return 0;
    this.busy = true;
    this.lastTry = this.now();
    try {
      return await this.fill(area);
    } finally {
      this.busy = false;
    }
  }

  async fill(area: TalentArea): Promise<number> {
    const spec = TALENT_AREA_SPEC[area];
    const slots = slotsFor(area, this.now() % 4294967296);
    const label = (id: string) => spec.tags.find((t) => t.id === id)?.label ?? id;
    const ask = `領域：${spec.label}（${spec.desc}）。請為下列每一位新人設計姓名與一句人設：\n${slots.map((s, i) => `${i + 1}. ${s.gender === "f" ? "女性" : "男性"}・${s.style === "jp" ? "日式姓名" : "西洋姓名"}・特質：${s.traits.map(label).join("、")}`).join("\n")}\n格式：{"people":[{"i":1,"name":"","kana":"","persona":""}]}`;
    const res = (await this.ai.ask("talent_newcomers", [{ role: "system", content: SYSTEM }, { role: "user", content: ask }], 1600)) as { people?: { i?: number; name?: string; kana?: string; persona?: string }[] } | null;
    if (!res?.people) return 0;

    const taken = Object.values(TALENT_BY_ID).map((t) => ({ name: t.name, persona: t.persona }));
    const good: { slot: Slot; name: string; kana: string; persona: string }[] = [];
    for (const p of res.people) {
      const slot = slots[Number(p.i) - 1];
      if (!slot || checkNewcomer(slot, p, [...taken, ...good])) continue;
      good.push({ slot, name: p.name!.trim(), kana: (p.kana ?? "").trim(), persona: p.persona!.trim() });
    }
    if (!good.length) return 0;

    // AI 自審：像真實人物、不雅或不合適的剔掉；審不成就整批不上
    const review = (await this.ai.ask(
      "talent_review",
      [
        { role: "system", content: "你是嚴格的內容審核員。找出清單裡姓名與真實名人或知名角色相同、相近，或人設不雅、歧視、涉及真實作品與品牌的項目。只輸出 JSON。" },
        { role: "user", content: `${good.map((g, i) => `${i + 1}. ${g.name}｜${g.persona}`).join("\n")}\n格式：{"reject":[編號]}` },
      ],
      300,
    )) as { reject?: unknown[] } | null;
    if (!review || !Array.isArray(review.reject)) return 0;
    const bad = new Set(review.reject.map(Number));

    let seq = Math.max(100, ...Object.keys(TALENT_BY_ID).filter((id) => id.startsWith(`${area}-`)).map((id) => Number(id.split("-")[1])));
    const year = ymdOfDay(this.today()).y;
    const added: Newcomer[] = [];
    for (const [i, g] of good.entries()) {
      if (bad.has(i + 1) || seq >= 999) continue;
      const id = `${area}-${String(++seq).padStart(3, "0")}`;
      const n: Newcomer = {
        id,
        area,
        name: g.name,
        ...(g.slot.style === "jp" ? { kana: g.kana } : {}),
        birthplace: (g.slot.style === "jp" ? HOMES : WEST_HOMES)[seq % (g.slot.style === "jp" ? HOMES.length : WEST_HOMES.length)]!,
        ageBand: g.slot.age < 20 ? "10s" : "20s",
        persona: g.persona,
        traits: g.slot.traits,
        gender: g.slot.gender,
        born: year - g.slot.age,
      };
      this.repo.addTalentNewcomer(id, JSON.stringify(n), this.now());
      added.push(n);
    }
    registerNewcomers(added);
    return added.length;
  }
}
