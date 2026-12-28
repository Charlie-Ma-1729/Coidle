// 新人球員：待出道的名單快用完時，用 AI 補一批姓名與一句人設（實力、年齡仍由程式決定）。
// 程式檢查＋AI 自審後入庫，管理指令 sports-remove 可下架。沒有金鑰就什麼都不做，球員用程式取名。
import type { Repo } from "../db/repo";
import { checkText, textSimilarity } from "../ai/validate";
import { realNameHit } from "../ai/realPeople";
import type { Asker } from "./talentNewcomers";

export const PROSPECT = { floor: 12, batch: 20, everyMs: 24 * 3_600_000 };

const SYSTEM = `你替一款繁體中文經營遊戲設計「虛構的日本新人球員」。
鐵則：姓名完全虛構，不可以和任何真實運動員、藝人、政治人物、歷史名人、作品角色相同或太像；不寫真實球隊、學校、品牌。
人設是一句話（不超過 30 字），寫個性、習慣或球風；不寫年齡、潛力、天分高低、數字、排名；內容健康。
姓名用漢字 3–5 字，姓與名之間一個半形空格。只輸出 JSON。`;

const RE_NAME = /^[一-鿿々ヶぁ-ゖ]{1,4} [一-鿿々ヶぁ-ゖ]{1,4}$/;

export function checkProspect(raw: { name?: unknown; persona?: unknown }, taken: readonly { name: string; persona: string }[]): string | null {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const persona = typeof raw.persona === "string" ? raw.persona.trim() : "";
  if (!RE_NAME.test(name)) return "姓名格式不符";
  if (realNameHit(name) || realNameHit(persona)) return "撞到真實人物";
  if ([...persona].length < 6 || [...persona].length > 30 || /[0-9０-９]|歲|天才|潛力|天分/.test(persona)) return "人設長度或用詞不符";
  if (checkText(persona, { min: 6, max: 60, allowPlaces: true })) return "人設用詞不符";
  if (taken.some((t) => t.name === name)) return "姓名重複";
  if (taken.some((t) => textSimilarity(persona, t.persona) >= 0.45)) return "人設太像";
  return null;
}

export class SportsNewcomerService {
  private busy = false;
  private lastTry = 0;
  constructor(
    private readonly repo: Repo,
    private readonly ai: Asker,
    private readonly now: () => number = Date.now,
  ) {}

  private all(): { id: string; sport: string; name: string; persona: string; hidden: boolean }[] {
    return this.repo.sportsNewcomers().map((r) => ({ id: r.id, hidden: !!r.hidden, ...(JSON.parse(r.data) as { sport: string; name: string; persona: string }) }));
  }

  /** 還沒出道的人太少的第一個運動 */
  short(): "baseball" | "soccer" | undefined {
    const world = this.repo.sportsWorld();
    if (!world) return undefined;
    const used = new Set((JSON.parse(world) as { usedProspects?: string[] }).usedProspects ?? []);
    const left = this.all().filter((p) => !p.hidden && !used.has(p.id));
    return (["baseball", "soccer"] as const).find((s) => left.filter((p) => p.sport === s).length < PROSPECT.floor);
  }

  async tick(): Promise<number> {
    if (this.busy || this.now() - this.lastTry < PROSPECT.everyMs) return 0;
    const sport = this.short();
    if (!sport) return 0;
    this.busy = true;
    this.lastTry = this.now();
    try {
      return await this.fill(sport);
    } finally {
      this.busy = false;
    }
  }

  async fill(sport: "baseball" | "soccer"): Promise<number> {
    const ask = `請設計 ${PROSPECT.batch} 位${sport === "baseball" ? "棒球" : "足球"}新人球員。格式：{"people":[{"name":"","persona":""}]}`;
    const res = (await this.ai.ask("sports_newcomers", [{ role: "system", content: SYSTEM }, { role: "user", content: ask }], 1600)) as { people?: { name?: string; persona?: string }[] } | null;
    if (!res?.people) return 0;
    const taken = this.all();
    const good: { name: string; persona: string }[] = [];
    for (const p of res.people) if (!checkProspect(p, [...taken, ...good])) good.push({ name: p.name!.trim(), persona: p.persona!.trim() });
    if (!good.length) return 0;
    const review = (await this.ai.ask(
      "sports_review",
      [
        { role: "system", content: "你是嚴格的內容審核員。找出清單裡姓名與真實運動員、名人或知名角色相同、相近，或人設不雅、歧視、涉及真實球隊學校品牌的項目。只輸出 JSON。" },
        { role: "user", content: `${good.map((g, i) => `${i + 1}. ${g.name}｜${g.persona}`).join("\n")}\n格式：{"reject":[編號]}` },
      ],
      300,
    )) as { reject?: unknown[] } | null;
    if (!review || !Array.isArray(review.reject)) return 0;
    const bad = new Set(review.reject.map(Number));
    let seq = taken.length;
    let n = 0;
    for (const [i, g] of good.entries()) {
      if (bad.has(i + 1)) continue;
      this.repo.addSportsNewcomer(`${sport === "baseball" ? "bb" : "sc"}-${String(++seq).padStart(4, "0")}`, JSON.stringify({ sport, ...g }), this.now());
      n++;
    }
    return n;
  }
}
