import { flavor } from "./flavor";
import {
  AUTO_RND_COST,
  AUTO_RND_QUALITY,
  BRIEF_APPEAL,
  BRIEF_PER_CATEGORY,
  BRIEF_TTL_DAYS,
  CATEGORIES,
  CATEGORY_BY_ID,
  EXCESS_TAG,
  MAX_APPEAL,
  MAX_COOKBOOK,
  MAX_TASTINGS,
  MAX_WORKSHOP_LOG,
  MENU_LIST_FRESHNESS,
  MENU_NOVELTY_DECAY,
  MENU_NOVELTY_FLOOR,
  MID_AT,
  ORIGINAL_QUALITY_CAP,
  PERSONA_BY_ID,
  REFINE_COST_RATE,
  REFINE_DECAY_CUT,
  REFINE_FRESH,
  REFINE_MAX,
  REFINE_TOPICS,
  REFINE_TASTE_EXTRA,
  REFINE_QUALITY,
  REFINE_TICKS,
  RND_BASE_COST,
  RND_PACE,
  TAGS,
  TICKS_PER_DAY,
  briefQualityBonus,
  briefRatio,
  dayOfTick,
  MID_BY_ID,
  midEventFor,
  midEventView,
  PERSONA_IDS,
  REGULAR_BY_ID,
  regularOf,
  REGULAR_SIGNATURE_BONUS,
  RND_CANCEL_REFUND,
  RND_TICKS,
  RND_TICKS_SPECIAL,
  SIGNATURE_IDX_CAP,
  SIGNATURE_IDX_DAILY,
  SLOT_KINDS,
  TAG_BY_ID,
  TASTING_TTL,
  WORKSHOP_INFO,
  comboKey,
  dishFitsShop,
  ingredientFitsCategory,
  menuSlots,
  trainingSkillBonus,
  rndCostOf,
  type Brief,
  type CategoryGroup,
  type Dish,
  type MenuEntry,
  type IngredientInfo,
  type MallState,
  type PersonaId,
  type RndJob,
  type RndPace,
  type RndOutcome,
  type Shop,
  type SlotKind,
} from "@coidle/shared";
import { applyPersonaIndex } from "./events";
import type { GuestResult } from "./guests";
import {
  INGREDIENTS,
  INGREDIENT_BY_ID,
  RECIPES,
  RECIPE_BY_ID,
  RECIPE_REGULAR,
  type ClueCond,
  type IngredientData,
  type RecipeData,
  type Unlock,
} from "./recipes";
import { createRng, hash32, type Rng } from "./rng";
import { bump } from "./meta";
import { addLog, nextId } from "./state";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
type Picks = Partial<Record<SlotKind, string>>;

function note(s: MallState, text: string): void {
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
}

// ───────── 素材解鎖與線索 ─────────

function unlocked(s: MallState, u: Unlock): boolean {
  switch (u.t) {
    case "start":
      return true;
    case "level":
      return s.level >= u.level;
    case "supplier": {
      const st = s.supply.suppliers.find((x) => x.id === u.id);
      return !!st && st.discovered && (u.rel === undefined || st.relationship >= u.rel);
    }
    case "regular": {
      const r = s.regulars.find((x) => x.id === u.id);
      return !!r && r.storyStage >= u.stage;
    }
    case "discoveries":
      return s.workshop.discovered.length >= u.n;
  }
}

function clueMet(s: MallState, c: ClueCond): boolean {
  switch (c.t) {
    case "regular": {
      const r = s.regulars.find((x) => x.id === c.id);
      return !!r && r.met && r.affinity >= c.affinity;
    }
    case "supplier": {
      const st = s.supply.suppliers.find((x) => x.id === c.id);
      return !!st && st.discovered && st.relationship >= c.rel;
    }
    case "level":
      return s.level >= c.level;
  }
}

function clueSource(c: ClueCond, s?: MallState): string {
  if (c.t === "regular") return (s ? regularOf(s, c.id) : REGULAR_BY_ID[c.id])?.name ?? "常客";
  if (c.t === "supplier") return "供應商";
  return "市井傳聞";
}

/** 有沒有開這個配方相關的店（沒開的話線索沒有意義，先不給） */
function recipeRelevant(s: MallState, r: RecipeData): boolean {
  return s.shops.some((x) => x.mode === "direct" && (r.categories ? r.categories.includes(x.category) : CATEGORY_BY_ID[x.category]?.group === r.group));
}

function toInfo(d: IngredientData): IngredientInfo {
  return { id: d.id, group: d.group, slot: d.slot, name: d.name, icon: d.icon, cost: d.cost, desc: d.desc, tags: { ...d.tags }, ...(d.categories ? { categories: d.categories } : {}) };
}

/** 一次認識超過這個數量的新素材，就合併成一則訊息（例如舊存檔第一次依業態重整素材） */
const NEW_INGREDIENT_BATCH = 3;

/** 把達成條件的素材與線索加進玩家的筆記（只增不減，可重複呼叫） */
/**
 * 舊存檔的作品沒有記研發的店：用 madeAt（店名）對到唯一一間店就回填 madeShopId；
 * 對不到（店已關、改過名、同名多間）就維持只看業態。回填後，上在別間店的菜單條目下架回食譜本（冪等）。
 */
function bindLegacyDishes(s: MallState): void {
  const ws = s.workshop;
  for (const d of ws.dishes) {
    if (d.madeShopId) continue;
    const owners = s.shops.filter((x) => x.name === d.madeAt);
    if (owners.length === 1) d.madeShopId = owners[0]!.id;
  }
  // 回填研發業態：原本的店還在就用它的；歇業了就從當時的店名（預設以業態名開頭）推
  for (const d of ws.dishes) {
    if (d.madeCategory) continue;
    const cat = s.shops.find((x) => x.id === d.madeShopId)?.category ?? CATEGORIES.find((c) => c.group === d.group && d.madeAt.startsWith(c.name))?.id;
    if (cat) d.madeCategory = cat;
  }
  const byId = new Map(ws.dishes.map((d) => [d.id, d]));
  let moved = 0;
  for (const shop of s.shops) {
    for (let i = shop.menu.length - 1; i >= 0; i--) {
      const dish = byId.get(shop.menu[i]!.dishId);
      if (!dish || dishFitsShop(dish, shop)) continue;
      unlistDish(s, shop.id, i);
      moved++;
    }
  }
  if (moved > 0) {
    addLog(s, "info", `🧹 菜單整理：作品只能在同業態的店上架，${moved} 道放錯店的已收回食譜本。`);
    note(s, `${moved} 道放錯店的菜單收回食譜本`);
  }
}

export function syncWorkshop(s: MallState): void {
  const ws = s.workshop;
  const silent = ws.ingredients.length === 0;
  const known = new Set(ws.ingredients.map((x) => x.id));
  // 舊存檔的素材沒有「給哪些業態用」：依目前的素材表回填（冪等）
  for (const info of ws.ingredients) {
    const want = INGREDIENT_BY_ID[info.id]?.categories;
    if (want && JSON.stringify(info.categories) !== JSON.stringify(want)) info.categories = want;
    // 特性值公開：認識素材就看得到（舊存檔補上；題目與特性條要靠它）
    const tags = INGREDIENT_BY_ID[info.id]?.tags;
    if (tags && !info.tags) {
      info.tags = { ...tags };
      ws.learned[info.id] = Object.keys(tags);
    }
  }
  bindLegacyDishes(s);
  const fresh: IngredientData[] = [];
  for (const d of INGREDIENTS) {
    if (known.has(d.id) || !unlocked(s, d.unlock)) continue;
    ws.ingredients.push(toInfo(d));
    ws.learned[d.id] = Object.keys(d.tags);
    // 起始素材本來就一開始會有，不特別通知
    if (!silent && d.unlock.t !== "start") fresh.push(d);
  }
  if (fresh.length > NEW_INGREDIENT_BATCH) {
    addLog(s, "info", `🧪 工坊新增了 ${fresh.length} 種素材，之後研發會依店面業態只列出合用的。`);
    note(s, `工坊新增了 ${fresh.length} 種素材`);
  } else {
    for (const d of fresh) {
      addLog(s, "info", `🧪 認識了新素材：${d.icon}「${d.name}」（${WORKSHOP_INFO[d.group].name}）`);
      note(s, `認識了新素材「${d.name}」`);
    }
  }
  const have = new Set(ws.clues.map((c) => c.id));
  for (const r of RECIPES) {
    if (!recipeRelevant(s, r)) continue;
    r.clues.forEach((c, i) => {
      const id = `${r.id}:${i}`;
      if (have.has(id) || !clueMet(s, c.cond)) return;
      ws.clues.push({ id, tick: s.tick, source: clueSource(c.cond, s), text: c.text, solved: ws.discovered.includes(r.id) });
      if (!silent) addLog(s, "info", `💡 新線索（${clueSource(c.cond, s)}）：${c.text}`);
    });
  }
}

// ───────── 判定（純函式，可重現） ─────────

export interface EvalResult {
  outcome: RndOutcome;
  recipe: RecipeData | null;
  quality: number;
  appeal: Partial<Record<PersonaId, number>>;
  /** 突出的特性 */
  tags: string[];
  totals: Record<string, number>;
  feedback: string[];
  clue: string | null;
  /** 普通創作的改進建議 */
  tips?: string[];
  /** 題目達成度 0–1（沒接題目＝0） */
  briefRatio: number;
}

export function chefLevel(s: MallState, shop: Shop): number {
  return shop.level + Math.floor((s.workshop.skill[shop.id] ?? 0) / 4) + trainingSkillBonus(s.groupVentures ?? s.ventures); // 集團的研修班：店員手藝 +1
}

export function tagTotals(picks: Picks): Record<string, number> {
  const t: Record<string, number> = {};
  for (const k of SLOT_KINDS) {
    const id = picks[k];
    const d = id ? INGREDIENT_BY_ID[id] : undefined;
    if (!d) continue;
    for (const [tag, v] of Object.entries(d.tags)) t[tag] = (t[tag] ?? 0) + v;
  }
  return t;
}

function matchScore(r: RecipeData, picks: Picks, totals: Record<string, number>): { score: number; broken: boolean; weakest: string | null; excess: string | null } {
  const needs = Object.entries(r.need);
  let sum = 0;
  let weakest: string | null = null;
  let worst = 2;
  for (const [tag, need] of needs) {
    const ratio = Math.min(1, (totals[tag] ?? 0) / need);
    sum += ratio;
    if (ratio < worst) {
      worst = ratio;
      weakest = tag;
    }
  }
  let broken = false;
  let excess: string | null = null;
  for (const [tag, max] of Object.entries(r.avoid ?? {})) {
    if ((totals[tag] ?? 0) > max) {
      broken = true;
      excess = tag;
    }
  }
  if (r.method && (!picks.method || !r.method.includes(picks.method))) broken = true;
  return { score: sum / needs.length, broken, weakest: worst < 1 ? weakest : null, excess };
}

/** 內容池裡有 AI 想的名字就挑一個沒用過的；池子空了回傳 null（而且完全不動亂數） */
function pooledDishName(s: MallState, category: string, rng: Rng): string | null {
  const used = new Set(s.workshop.dishes.map((d) => d.name));
  const pool = (flavor().dishes?.(category) ?? []).filter((n) => !used.has(n));
  if (pool.length === 0) return null;
  return pool[rng.int(0, pool.length - 1)]!;
}

function autoName(group: CategoryGroup, picks: Picks): string {
  const w = (k: SlotKind) => (picks[k] ? INGREDIENT_BY_ID[picks[k]!]?.word ?? "" : "");
  return `${w("season")}${w("method")}${w("base")}${WORKSHOP_INFO[group].suffix}`;
}

export interface EvalOpts {
  pace?: RndPace;
  auto?: boolean;
  brief?: Brief;
}

/**
 * 判定（純函式、沒有亂數）：同樣的素材＋廚藝＋節奏＋題目，結果永遠一樣。
 * 風險不是運氣，而是「搭配失衡」（某特性超過 EXCESS_TAG）與花費。
 */
export function evaluate(category: string, picks: Picks, skill: number, discovered: string[], opts: EvalOpts = {}): EvalResult {
  const group = CATEGORY_BY_ID[category]?.group ?? "food";
  const tagDefs = TAG_BY_ID[group];
  const totals = tagTotals(picks);
  const paceQ = RND_PACE[opts.pace ?? "std"].quality + (opts.auto ? AUTO_RND_QUALITY : 0);
  const ratio = opts.brief ? briefRatio(opts.brief.want, totals) : 0;
  const briefQ = briefQualityBonus(ratio);
  const base = { recipe: null as RecipeData | null, totals, clue: null as string | null, briefRatio: ratio };
  /** 題目達成時，客群對這道作品的吸引力加成 */
  const withBrief = (appeal: Partial<Record<PersonaId, number>>): Partial<Record<PersonaId, number>> => {
    if (!opts.brief || ratio < 0.5) return appeal;
    const p = opts.brief.persona;
    return { ...appeal, [p]: Math.min(MAX_APPEAL, Math.round(((appeal[p] ?? 0) + BRIEF_APPEAL * ratio) * 100) / 100) };
  };
  const top = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .filter(([, v]) => v >= 3)
    .map(([k]) => k);

  const cands = RECIPES.filter((r) => r.group === group && (!r.categories || r.categories.includes(category)));
  const scored = cands.map((r) => ({ r, m: matchScore(r, picks, totals) }));
  const full = scored.filter((x) => x.m.score >= 0.999 && !x.m.broken && !discovered.includes(x.r.id)).sort((a, b) => b.r.quality - a.r.quality)[0];
  if (full) {
    const r = full.r;
    return {
      ...base,
      outcome: "signature",
      recipe: r,
      quality: clamp(Math.round(r.quality + Math.min(6, skill * 1.5)) + paceQ + briefQ, 50, 98),
      appeal: withBrief({ ...r.appeal }),
      tags: Object.keys(r.need),
      feedback: [`${WORKSHOP_INFO[group].tasting}的人都愣住了——這就是那個「${WORKSHOP_INFO[group].legend}」！`],
    };
  }

  // 失衡：某個特性太過頭
  const over = Object.entries(totals).find(([, v]) => v > EXCESS_TAG);
  if (over) {
    return { ...base, outcome: "flop", quality: 0, appeal: {}, tags: [], feedback: [tagDefs[over[0]]?.much ?? "搭配失衡"] };
  }

  // 普通創作
  const grades = SLOT_KINDS.reduce((a, k) => a + ((picks[k] && INGREDIENT_BY_ID[picks[k]!]?.grade) || 1) - 1, 0);
  const raw = clamp(36 + 4 * Math.min(4, top.length) + 3 * grades + 2 * skill, 30, 68);
  const quality = clamp(raw + paceQ + briefQ, 30, ORIGINAL_QUALITY_CAP);
  const appeal: Partial<Record<PersonaId, number>> = {};
  for (const p of PERSONA_IDS) {
    let a = 0;
    for (const [tag, v] of Object.entries(totals)) a += Math.min(1, v / 5) * (tagDefs[tag]?.appeal[p] ?? 0) * 0.5;
    if (a >= 0.08) appeal[p] = Math.min(0.45, Math.round(a * 100) / 100);
  }
  const feedback = top.slice(0, 2).map((t) => tagDefs[t]?.good ?? "").filter(Boolean);
  if (top.length === 0) feedback.push(`平淡無奇，客人大概${WORKSHOP_INFO[group].consume}過就忘了。`);
  if (opts.brief) feedback.push(ratio >= 0.999 ? `完全符合「${opts.brief.title}」的期待！` : ratio >= 0.5 ? `大致符合「${opts.brief.title}」，還差一點。` : `和「${opts.brief.title}」的期待差很多。`);

  // 接近某個還沒發現的配方：給方向
  const near = scored.filter((x) => !discovered.includes(x.r.id) && x.m.score >= 0.6 && x.m.score < 0.999).sort((a, b) => b.m.score - a.m.score)[0];
  let clue: string | null = null;
  if (near?.m.weakest) clue = `隱約有種接近某個隱藏${group === "food" ? "風味" : "招牌"}的感覺——${tagDefs[near.m.weakest]?.lack ?? "還差一點"}。`;
  else if (near?.m.excess) clue = `隱約有種接近某個隱藏${group === "food" ? "風味" : "招牌"}的感覺——但${tagDefs[near.m.excess]?.much ?? "有個特性太過頭了"}。`;
  else if (near && near.m.broken) clue = `隱約有種接近某個隱藏${group === "food" ? "風味" : "招牌"}的感覺——也許換一種${WORKSHOP_INFO[group].slots.method}？`;
  if (scored.some((x) => discovered.includes(x.r.id) && x.m.score >= 0.999 && !x.m.broken)) feedback.push(`${WORKSHOP_INFO[group].taste}和你的招牌很像，沒什麼新意。`);
  return { ...base, outcome: "original", quality, appeal: withBrief(appeal), tags: top.slice(0, 3), feedback, clue, tips: improvementTips({ group, picks, totals, top, skill, pace: opts.pace ?? "std", brief: opts.brief, ratio, auto: !!opts.auto, quality }) };
}

/**
 * 普通創作的「怎麼改會更好」：只講做法，不透露隱藏配方的名字。
 * 依影響大小挑最多 4 條：題目缺口、素材等級、特性數量、接近失衡、精工、廚藝。
 */
function improvementTips(c: { group: CategoryGroup; picks: Picks; totals: Record<string, number>; top: string[]; skill: number; pace: RndPace; brief?: Brief; ratio: number; auto: boolean; quality: number }): string[] {
  const tagDefs = TAG_BY_ID[c.group];
  const tips: string[] = [];
  if (c.brief && c.ratio < 0.999) {
    const gaps = Object.entries(c.brief.want)
      .map(([tag, need]) => ({ tag, gap: need - (c.totals[tag] ?? 0) }))
      .filter((g) => g.gap > 0)
      .sort((a, b) => b.gap - a.gap)
      .slice(0, 2);
    if (gaps.length > 0) tips.push(`題目「${c.brief.title}」還缺：${gaps.map((g) => `「${tagDefs[g.tag]?.name ?? g.tag}」`).join("、")}。換一兩樣有這些特性的素材，達成題目品質 +6 並提高客群興趣。`);
  } else if (!c.brief) {
    tips.push("接上今天的題目再研發：照題目要求搭配，品質最多 +6，還會吸引指定客群。");
  }
  const weak = SLOT_KINDS.map((k) => ({ k, d: c.picks[k] ? INGREDIENT_BY_ID[c.picks[k]!] : undefined })).filter((x) => x.d && (x.d.grade ?? 1) <= 1);
  if (weak.length > 0) tips.push(`「${weak.slice(0, 2).map((x) => x.d!.name).join("」「")}」是基本款素材，換成更高級的素材，每一格品質 +3。`);
  if (c.top.length < 3) tips.push(`突出的特性只有 ${c.top.length} 種：讓兩三樣素材偏同一個方向（同一特性加到 3 以上），${c.group === "food" ? "風味" : "風格"}才會明確、品質更高。`);
  const near = Object.entries(c.totals).filter(([, v]) => v >= EXCESS_TAG - 2 && v <= EXCESS_TAG);
  if (near.length > 0) tips.push(`「${tagDefs[near[0]![0]]?.name ?? near[0]![0]}」已經偏多，再加就會搭配失衡，要加料的話換別的特性。`);
  if (c.pace !== "fine") tips.push("改用「精工」節奏：時間 +25%、費用 +20%，品質 +4。");
  if (c.auto) tips.push("一鍵研發的素材是隨機搭的，自己挑素材通常會更好。");
  if (c.skill < 4) tips.push("店員手藝越高，品質越好（店面升級、做更多次研發都會累積）。");
  tips.push(`想做出隱藏的招牌${c.group === "food" ? "風味" : "作品"}？看看「筆記」分頁裡的線索簿，或參考上面的 💡 提示。`);
  return tips.slice(0, 4);
}

// ───────── 研發 ─────────

function pickData(s: MallState, category: string, group: CategoryGroup, picks: Picks): { ok: true; list: IngredientData[] } | { ok: false; error: string } {
  const known = new Set(s.workshop.ingredients.map((x) => x.id));
  const list: IngredientData[] = [];
  for (const k of SLOT_KINDS) {
    const id = picks[k];
    if (!id) {
      if (k !== "special") return { ok: false, error: `還沒選${WORKSHOP_INFO[group].slots[k]}` };
      continue;
    }
    const d = INGREDIENT_BY_ID[id];
    if (!d || !known.has(id) || d.slot !== k || d.group !== group) return { ok: false, error: "素材無效或你還不認識它" };
    if (!ingredientFitsCategory(d, category)) return { ok: false, error: "這個素材不適合這種店" };
    list.push(d);
  }
  return { ok: true, list };
}

/**
 * 請人試作：從這間店認得的素材裡，隨機挑一組還沒試過的搭配（決定性：同 seed／tick／店同結果）。
 * 有題目時多試幾組（只收不失衡的），挑達成度最高的那組。
 */
function autoPicks(s: MallState, shop: Shop, brief?: Brief): Picks | null {
  const rng = createRng(hash32(s.seed ^ 0x4a17c3, (Number(shop.id.replace(/\D/g, "")) || 0) * 7919 + s.tick));
  const pool = (k: SlotKind) => s.workshop.ingredients.filter((i) => ingredientFitsCategory(i, shop.category) && i.slot === k);
  const base = pool("base");
  const season = pool("season");
  const method = pool("method");
  if (base.length === 0 || season.length === 0 || method.length === 0) return null;
  let best: Picks | null = null;
  let bestRatio = -1;
  for (let n = 0; n < (brief ? 120 : 60); n++) {
    const picks: Picks = { base: base[rng.int(0, base.length - 1)]!.id, season: season[rng.int(0, season.length - 1)]!.id, method: method[rng.int(0, method.length - 1)]!.id };
    if (comboKey(shop.category, picks) in s.workshop.tried) continue;
    if (!brief) return picks;
    const totals = tagTotals(picks);
    if (Object.values(totals).some((v) => v > EXCESS_TAG)) continue;
    const r = briefRatio(brief.want, totals);
    if (r > bestRatio) {
      best = picks;
      bestRatio = r;
    }
  }
  return best;
}

export interface StartOpts {
  auto?: boolean;
  pace?: RndPace;
  briefId?: string;
}

export function startRnd(s: MallState, shopId: string, picks: Picks, opts: StartOpts = {}): GuestResult {
  const shop = s.shops.find((x) => x.id === shopId);
  const cat = shop && CATEGORY_BY_ID[shop.category];
  if (!shop || !cat) return { ok: false, error: "找不到這間店" };
  if (shop.mode !== "direct") return { ok: false, error: "出租的店由租戶自己研發" };
  if (s.workshop.jobs.some((j) => j.shopId === shopId)) return { ok: false, error: "這間店正在研發，等完成再開始下一件" };
  const auto = opts.auto === true;
  // 題目先找出來（用掉要等確定開工才扣）
  let brief: Brief | undefined;
  let briefIdx = -1;
  if (opts.briefId) {
    const bl = s.workshop.briefs ?? [];
    briefIdx = bl.findIndex((b) => b.id === opts.briefId);
    const b = bl[briefIdx];
    if (!b || b.expireTick <= s.tick) return { ok: false, error: "這張題目已經過期了" };
    if (b.category !== shop.category) return { ok: false, error: "這張題目不是給這種店的" };
    brief = b;
  }
  if (auto) {
    // 請人試作：素材交給對方依題目（沒題目就隨機）搭配、品質略低、費用多 30%
    const ap = autoPicks(s, shop, brief);
    if (!ap) return { ok: false, error: "找不到新的搭配可以試（先認識更多素材）" };
    picks = ap;
  }
  const pd = pickData(s, shop.category, cat.group, picks);
  if (!pd.ok) return pd;
  const pace: RndPace = auto ? "std" : opts.pace && opts.pace in RND_PACE ? opts.pace : "std";
  const P = RND_PACE[pace];
  const sig = comboKey(shop.category, picks);
  const prev = s.workshop.tried[sig];
  if (prev === "signature") return { ok: false, error: "這個組合已經做出招牌了，直接去食譜本上架吧" };
  if (prev === "original") return { ok: false, error: "這個組合你試過了（做出的是普通創作），換個搭配，或到食譜本「精進」那道作品" };
  if (prev === "flop") return { ok: false, error: "這個組合你試過了（搭配失衡），換個搭配吧" };
  const cost = Math.round(rndCostOf(cat.group, pd.list.map((d) => d.cost)) * P.cost * (auto ? AUTO_RND_COST : 1));
  if (s.funds < cost) return { ok: false, error: "資金不足" };
  if (brief) (s.workshop.briefs ?? []).splice(briefIdx, 1); // 一張題目只能用一次
  s.funds -= cost;
  s.today.purchases += cost;
  const ticks = Math.round((picks.special ? RND_TICKS_SPECIAL : RND_TICKS) * P.time);
  const job: RndJob = { uid: nextId(s, "rnd"), shopId, picks: { ...picks }, startTick: s.tick, endTick: s.tick + ticks, cost, sig };
  if (auto) job.auto = true;
  if (pace !== "std") job.pace = pace;
  if (brief) job.brief = brief;
  s.workshop.jobs.push(job);
  addLog(s, "info", `🧪 「${shop.name}」開始${auto ? "請人" : ""}${WORKSHOP_INFO[cat.group].verb}${pace !== "std" ? `（${P.label}）` : ""}${brief ? `，題目：${brief.title}` : ""}。`);
  return { ok: true, note: `開始研發（花 ${cost}）` };
}

/** 精進：把食譜本裡的作品再打磨一次——不用重新搭配、不用題目，品質＋、新鮮度回升、之後退流行變慢 */
export function refineDish(s: MallState, shopId: string, dishId: string, topic?: string): GuestResult {
  const shop = s.shops.find((x) => x.id === shopId);
  const cat = shop && CATEGORY_BY_ID[shop.category];
  const dish = s.workshop.dishes.find((d) => d.id === dishId);
  if (!shop || !cat) return { ok: false, error: "找不到這間店" };
  if (!dish) return { ok: false, error: "找不到這道作品" };
  if (shop.mode !== "direct") return { ok: false, error: "出租的店由租戶自己研發" };
  if (!dishFitsShop(dish, shop)) return { ok: false, error: "這道作品只能在同業態的店精進" };
  if (s.workshop.jobs.some((j) => j.shopId === shopId)) return { ok: false, error: "這間店正在研發，等完成再開始下一件" };
  if (topic !== undefined && topic !== "" && !REFINE_TOPICS.some((x) => x.id === topic)) return { ok: false, error: "沒有這個改良題目" };
  if (topic && dish.group !== "food") return { ok: false, error: "改良題目只有餐飲作品才有" };
  const v = dish.version ?? 0;
  if (v >= REFINE_MAX) return { ok: false, error: "這道作品已經精進到頂了" };
  const cost = Math.round(RND_BASE_COST[cat.group] * REFINE_COST_RATE);
  if (s.funds < cost) return { ok: false, error: "資金不足" };
  s.funds -= cost;
  s.today.purchases += cost;
  s.workshop.jobs.push({ uid: nextId(s, "rnd"), shopId, picks: { ...dish.picks }, startTick: s.tick, endTick: s.tick + REFINE_TICKS, cost, sig: `refine:${dish.id}:${v + 1}`, refine: dish.id, ...(topic ? { topic } : {}) });
  addLog(s, "info", `🔧 「${shop.name}」開始精進「${dish.name}」。`);
  return { ok: true, note: `開始精進（花 ${cost}）` };
}

function resolveRefine(s: MallState, job: RndJob): void {
  const shop = s.shops.find((x) => x.id === job.shopId);
  const dish = s.workshop.dishes.find((d) => d.id === job.refine);
  if (!shop || !dish) return;
  const cap = dish.signature ? 98 : ORIGINAL_QUALITY_CAP;
  dish.version = (dish.version ?? 0) + 1;
  dish.quality = Math.min(cap, dish.quality + REFINE_QUALITY + (job.topic === "taste" ? REFINE_TASTE_EXTRA : 0));
  if (job.topic === "taste" || job.topic === "shelf" || job.topic === "limited") {
    dish.imp = { ...(dish.imp ?? {}), [job.topic]: (dish.imp?.[job.topic] ?? 0) + 1 };
  }
  dish.novelty = Math.min(100, dish.novelty + REFINE_FRESH);
  for (const x of s.shops) {
    for (const e of x.menu) {
      if (e.dishId !== dish.id) continue;
      e.quality = dish.quality;
      e.novelty = Math.min(100, e.novelty + REFINE_FRESH);
    }
  }
  addLog(s, "info", `🔧 「${shop.name}」把「${dish.name}」精進了（第 ${dish.version} 次）：品質 ${dish.quality}。`);
  note(s, `「${dish.name}」精進完成`);
}

const groupOf = (shop?: Pick<Shop, "category">) => CATEGORY_BY_ID[shop?.category ?? ""]?.group ?? "food";

/** 研發過半時出中途事件（只看研發編號與種子；不暫停時間、不用小遊戲，沒人理就採預設） */
function maybeStartMid(s: MallState, job: RndJob): void {
  if (job.mid) return;
  const total = job.endTick - job.startTick;
  if (total < 8 || s.tick < job.startTick + Math.floor(total * MID_AT)) return;
  const h = hash32(s.seed ^ 0x3b1d, [...job.uid].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7));
  const shop = s.shops.find((x) => x.id === job.shopId);
  const ev = midEventView(midEventFor(h).id, groupOf(shop))!;
  job.mid = { kind: ev.id, skill: 0 };
  addLog(s, "info", `${ev.icon} 「${shop?.name ?? "工坊"}」的研發出了狀況：${ev.title}。到完成前都可以處理，沒處理就照預設。`);
}

/** 把選項套用在研發上：扣費、加減廚藝經驗；風險用雜湊決定（重放結果相同） */
function applyMid(s: MallState, job: RndJob, optionId: string, auto: boolean): GuestResult {
  const mid = job.mid;
  const shop = s.shops.find((x) => x.id === job.shopId);
  const ev = mid && midEventView(mid.kind, groupOf(shop));
  const opt = ev?.options.find((o) => o.id === optionId);
  if (!mid || !ev || !opt) return { ok: false, error: "沒有這個選項" };
  if (mid.pick) return { ok: false, error: "這件事已經處理過了" };
  const cost = Math.round(job.cost * opt.costPct);
  if (cost > 0) {
    if (s.funds < cost) return { ok: false, error: `資金不足（要 ¥${cost.toLocaleString("en-US")}）` };
    s.funds -= cost;
    s.today.purchases += cost;
  }
  let skill = opt.skill;
  if (opt.risk) {
    const roll = createRng(hash32(hash32(s.seed ^ 0x77e1, job.startTick), opt.id.length * 977 + opt.id.charCodeAt(0))).next();
    if (roll < opt.risk.p) skill += opt.risk.skill;
  }
  mid.pick = opt.id;
  mid.skill = skill;
  if (auto) mid.auto = true;
  addLog(s, "info", `${ev.icon} 「${shop?.name ?? "工坊"}」：${ev.title}→${opt.label}${skill > 0 ? "，進展順利" : skill < 0 ? "，不太順" : ""}。`);
  return { ok: true, note: `${opt.label}${cost > 0 ? `（花 ¥${cost.toLocaleString("en-US")}）` : ""}` };
}

export function resolveRndEvent(s: MallState, shopId: string, optionId: string): GuestResult {
  const job = s.workshop.jobs.find((j) => j.shopId === shopId);
  if (!job) return { ok: false, error: "這間店沒有進行中的研發" };
  if (!job.mid) return { ok: false, error: "研發還沒出狀況" };
  return applyMid(s, job, String(optionId), false);
}

export function cancelRnd(s: MallState, shopId: string): GuestResult {
  const i = s.workshop.jobs.findIndex((j) => j.shopId === shopId);
  const job = s.workshop.jobs[i];
  if (!job) return { ok: false, error: "這間店沒有進行中的研發" };
  const refund = Math.round(job.cost * RND_CANCEL_REFUND);
  s.funds += refund;
  s.workshop.jobs.splice(i, 1);
  return { ok: true, note: `取消研發，退回 ${refund}` };
}

function resolveJob(s: MallState, job: RndJob, rng: Rng): void {
  const ws = s.workshop;
  const shop = s.shops.find((x) => x.id === job.shopId);
  const cat = shop && CATEGORY_BY_ID[shop.category];
  if (!shop || !cat) return;
  if (job.refine) return resolveRefine(s, job);
  const res = evaluate(shop.category, job.picks, chefLevel(s, shop) + (job.mid?.skill ?? 0), ws.discovered, { pace: job.pace, auto: !!job.auto, brief: job.brief });
  ws.tried[job.sig] = res.outcome;
  bump(s, "research");
  if (res.outcome === "signature") bump(s, "signatures");
  ws.skill[shop.id] = (ws.skill[shop.id] ?? 0) + 1;

  let dishId: string | null = null;
  let dishName: string | null = null;
  if (res.outcome === "signature" || res.outcome === "original") {
    const sigDish = res.outcome === "signature" && res.recipe;
    const r = res.recipe;
    const icon = (sigDish && r ? r.icon : (job.picks.special && INGREDIENT_BY_ID[job.picks.special]?.icon) || INGREDIENT_BY_ID[job.picks.method ?? ""]?.icon) || "🍽️";
    const dish: Dish = {
      id: nextId(s, "dish"),
      name: sigDish && r ? r.name : pooledDishName(s, cat.id, rng) ?? autoName(cat.group, job.picks),
      icon,
      group: cat.group,
      categories: sigDish && r ? r.categories : undefined,
      recipeId: sigDish && r ? r.id : null,
      signature: !!sigDish,
      quality: res.quality,
      appeal: res.appeal,
      tags: res.tags,
      desc: sigDish && r ? r.desc : "自己摸索出來的搭配。",
      madeTick: s.tick,
      madeAt: shop.name,
      madeShopId: shop.id,
      madeCategory: cat.id,
      picks: { ...job.picks },
      novelty: 100,
      listedCount: 0,
      ...(job.brief ? { briefTitle: job.brief.title } : {}),
    };
    // 食譜本滿了就丟掉最舊、沒上架的原創品
    const listed = new Set(s.shops.flatMap((x) => x.menu.map((e) => e.dishId)));
    while (ws.dishes.length >= MAX_COOKBOOK) {
      const idx = ws.dishes.findIndex((d) => !d.signature && !listed.has(d.id));
      if (idx < 0) break;
      ws.dishes.splice(idx, 1);
    }
    ws.dishes.push(dish);
    dishId = dish.id;
    dishName = dish.name;
    if (sigDish && r) {
      ws.discovered.push(r.id);
      for (const c of ws.clues) if (c.id.startsWith(`${r.id}:`)) c.solved = true;
      addLog(s, "info", `🌟 研發成功！「${shop.name}」做出了招牌「${r.name}」！`);
      note(s, `「${shop.name}」研發出招牌「${r.name}」`);
    } else {
      addLog(s, "info", `🧪 「${shop.name}」的研發完成：${dish.name}（普通創作）。`);
    }
  } else {
    addLog(s, "info", `🧪 「${shop.name}」的研發結果：${res.outcome === "flop" ? "搭配失衡，失敗了" : res.outcome === "burnt" ? "手滑報銷了" : cat.group === "food" ? "配方對了、火候差一點" : "方向對了、完成度差一點"}。`);
  }

  ws.tastings.push({
    uid: nextId(s, "tst"),
    shopId: shop.id,
    createdTick: s.tick,
    deadlineTick: s.tick + TASTING_TTL,
    outcome: res.outcome,
    dishId,
    picks: { ...job.picks },
    feedback: res.feedback,
    clue: res.clue,
    ...(res.tips && res.tips.length > 0 ? { tips: res.tips } : {}),
    learned: [],
    ...(job.brief ? { brief: { title: job.brief.title, ratio: Math.round(res.briefRatio * 100) / 100 } } : {}),
  });
  while (ws.tastings.length > MAX_TASTINGS) ws.tastings.shift();
  ws.log.push({ tick: s.tick, shopName: shop.name, picks: { ...job.picks }, outcome: res.outcome, dishName, feedback: [...res.feedback, ...(res.clue ? [res.clue] : [])] });
  while (ws.log.length > MAX_WORKSHOP_LOG) ws.log.shift();
  syncWorkshop(s);
}

/** 每個 tick：完成到期的研發、處理逾時的試吃（有空欄位就自動上架） */
export function workshopTick(s: MallState, rng: Rng): void {
  const ws = s.workshop;
  if (ws.jobs.length === 0 && ws.tastings.length === 0) return;
  for (const j of ws.jobs) if (!j.mid && !j.refine && j.endTick > s.tick) maybeStartMid(s, j);
  if (ws.jobs.some((j) => j.endTick <= s.tick)) {
    const due = ws.jobs.filter((j) => j.endTick <= s.tick);
    for (const j of due) if (j.mid && !j.mid.pick) applyMid(s, j, MID_BY_ID[j.mid.kind]?.defaultOption ?? "", true);
    ws.jobs = ws.jobs.filter((j) => j.endTick > s.tick);
    for (const j of due) resolveJob(s, j, rng);
  }
  if (ws.tastings.some((t) => t.deadlineTick <= s.tick)) {
    const expired = ws.tastings.filter((t) => t.deadlineTick <= s.tick);
    ws.tastings = ws.tastings.filter((t) => t.deadlineTick > s.tick);
    for (const t of expired) {
      const shop = s.shops.find((x) => x.id === t.shopId);
      if (!shop || !t.dishId) continue;
      if (shop.menu.length < menuSlots(shop.level)) {
        const r = listDish(s, shop.id, t.dishId);
        if (r.ok) addLog(s, "info", `🍽️ 沒人處理${WORKSHOP_INFO[CATEGORY_BY_ID[shop.category]?.group ?? "food"].tasting}結果，「${shop.name}」自動把新作品上架了。`);
      }
    }
  }
}

// ───────── 菜單 ─────────

/** 這間店的「上架清單」叫什麼：餐飲＝菜單，零售＝陳列，娛樂＝節目單，服務＝療程表 */
const menuWord = (shop: Pick<Shop, "category">): string => WORKSHOP_INFO[CATEGORY_BY_ID[shop.category]?.group ?? "food"].menu;

export function listDish(s: MallState, shopId: string, dishId: string, slotIndex?: number): GuestResult {
  const shop = s.shops.find((x) => x.id === shopId);
  const dish = s.workshop.dishes.find((d) => d.id === dishId);
  if (!shop || !dish) return { ok: false, error: "找不到這間店或這道作品" };
  if (shop.mode !== "direct") return { ok: false, error: `出租的店由租戶決定${menuWord(shop)}` };
  if (!dishFitsShop(dish, shop)) return { ok: false, error: "這道作品只能在同業態的店上架" };
  if (shop.menu.some((e) => e.dishId === dishId)) return { ok: false, error: `已經在這間店的${menuWord(shop)}上了` };
  const slots = menuSlots(shop.level);
  let idx = slotIndex;
  if (idx === undefined) {
    if (shop.menu.length >= slots) return { ok: false, error: `${menuWord(shop)}滿了，請選一個換掉` };
    idx = shop.menu.length;
  }
  if (!Number.isInteger(idx) || idx < 0 || idx >= slots || idx > shop.menu.length) return { ok: false, error: "欄位無效" };
  if (idx < shop.menu.length) unlistDish(s, shopId, idx);
  shop.menu.splice(Math.min(idx, shop.menu.length), 0, {
    dishId: dish.id,
    name: dish.name,
    icon: dish.icon,
    signature: dish.signature,
    recipeId: dish.recipeId,
    quality: dish.quality,
    appeal: dish.appeal,
    novelty: s.shops.flatMap((x) => x.menu).find((e) => e.dishId === dish.id)?.novelty ?? dish.novelty,
    listedTick: s.tick,
  });
  if (dish.listedCount === 0) {
    shop.freshness = Math.min(100, shop.freshness + MENU_LIST_FRESHNESS[dish.signature ? "signature" : "original"]);
    const regId = dish.recipeId ? RECIPE_REGULAR[dish.recipeId] : undefined;
    const reg = regId ? s.regulars.find((x) => x.id === regId) : undefined;
    if (reg?.met) {
      reg.affinity = Math.min(100, reg.affinity + REGULAR_SIGNATURE_BONUS);
      addLog(s, "info", `💞 「${regularOf(s, reg.id)?.name}」${WORKSHOP_INFO[CATEGORY_BY_ID[shop.category]?.group ?? "food"].regularJoy}，開心得不得了！`);
    }
  }
  dish.listedCount++;
  return { ok: true, note: `「${dish.name}」上架了` };
}

export function unlistDish(s: MallState, shopId: string, slotIndex: number): GuestResult {
  const shop = s.shops.find((x) => x.id === shopId);
  const e = shop?.menu[slotIndex];
  if (!shop || !e) return { ok: false, error: "這個欄位沒有東西" };
  const dish = s.workshop.dishes.find((d) => d.id === e.dishId);
  if (dish) dish.novelty = e.novelty; // 收起來的新鮮度帶著走，不能靠下架再上架洗新
  shop.menu.splice(slotIndex, 1);
  return { ok: true, note: `「${e.name}」下架了` };
}

export function discardDish(s: MallState, dishId: string): GuestResult {
  const i = s.workshop.dishes.findIndex((d) => d.id === dishId);
  const dish = s.workshop.dishes[i];
  if (!dish) return { ok: false, error: "找不到這道作品" };
  if (dish.signature) return { ok: false, error: "招牌不能丟掉" };
  if (s.shops.some((x) => x.menu.some((e) => e.dishId === dishId))) return { ok: false, error: "還在上架中，請先下架" };
  s.workshop.dishes.splice(i, 1);
  return { ok: true, note: `丟掉了「${dish.name}」` };
}

export function tastingAction(s: MallState, uid: string, action: "list" | "keep" | "discard", slotIndex?: number): GuestResult {
  const i = s.workshop.tastings.findIndex((t) => t.uid === uid);
  const t = s.workshop.tastings[i];
  if (!t) return { ok: false, error: "這份研發結果已經處理過了" };
  if (action === "list") {
    if (!t.dishId) return { ok: false, error: "沒有可以上架的成品" };
    const r = listDish(s, t.shopId, t.dishId, slotIndex);
    if (!r.ok) return r;
    s.workshop.tastings.splice(i, 1);
    return r;
  }
  if (action === "discard" && t.dishId) {
    const r = discardDish(s, t.dishId);
    if (!r.ok) return r;
  }
  s.workshop.tastings.splice(i, 1);
  return { ok: true, note: action === "keep" ? "收進作品本了" : "處理好了" };
}

// ───────── 日結算 ─────────

export function workshopDaily(s: MallState): void {
  const listed = new Set<string>();
  const hot: { persona: PersonaId }[] = [];
  // 同一道作品在幾間店上架都共用一個新鮮度：每天只退一次
  const dishes = new Map(s.workshop.dishes.map((d) => [d.id, d]));
  const entries = new Map<string, MenuEntry[]>();
  for (const shop of s.shops) for (const e of shop.menu) entries.set(e.dishId, [...(entries.get(e.dishId) ?? []), e]);
  for (const [id, list] of entries) {
    listed.add(id);
    const dish = dishes.get(id);
    const first = list[0]!;
    const slow = 1 - REFINE_DECAY_CUT * (dish?.version ?? 0); // 精進過的作品退流行比較慢
    const next = Math.max(MENU_NOVELTY_FLOOR, Math.min(...list.map((e) => e.novelty)) - MENU_NOVELTY_DECAY[first.signature ? "signature" : "original"] * slow);
    for (const e of list) e.novelty = next;
    if (dish) dish.novelty = next;
    if (first.signature && next >= 40) {
      const best = Object.entries(first.appeal).sort((a, b) => b[1] - a[1])[0];
      if (best) hot.push({ persona: best[0] as PersonaId });
    }
  }
  // 沒上架的作品慢慢回復新鮮度（收起來一陣子再推出，客人又覺得新鮮）
  for (const d of s.workshop.dishes) if (!listed.has(d.id)) d.novelty = Math.min(100, d.novelty + 3);
  // 招牌帶來的口碑（有上限）
  let budget = SIGNATURE_IDX_CAP;
  for (const h of hot) {
    const amt = Math.min(SIGNATURE_IDX_DAILY, budget);
    if (amt <= 0) break;
    applyPersonaIndex(s, h.persona, amt);
    budget -= amt;
  }
  refreshBriefs(s);
}

/**
 * 題目：每個遊戲日把過期的清掉，再補到每種有直營店的業態各 BRIEF_PER_CATEGORY 張。
 * 只看 (seed, 日序, 業態, 序號) 的雜湊，不抽引擎亂數，所以離線補算與逐 tick 算結果相同。
 * 題目一定湊得出來：先用這種店「現在認得的素材」隨機搭幾十組不失衡的，挑出某客群偏好的兩個特性都有 2 分以上的，
 * 門檻取該組合實際分數（最多 3）；找不到就換下一個客群，都找不到就這天先不出。
 */
export function refreshBriefs(s: MallState): void {
  const ws = s.workshop;
  const list = (ws.briefs ??= []).filter((b) => b.expireTick > s.tick && ws.ingredients.length > 0);
  const cats = [...new Set(s.shops.filter((x) => x.mode === "direct").map((x) => x.category))].filter((c) => CATEGORY_BY_ID[c]);
  const day = dayOfTick(s.tick);
  for (const cid of cats) {
    const cat = CATEGORY_BY_ID[cid]!;
    const g = cat.group;
    const pool = (k: SlotKind) => ws.ingredients.filter((i) => ingredientFitsCategory(i, cid) && i.slot === k);
    const base = pool("base");
    const season = pool("season");
    const method = pool("method");
    const special = pool("special");
    if (base.length === 0 || season.length === 0 || method.length === 0) continue;
    for (let k = list.filter((b) => b.category === cid).length; k < BRIEF_PER_CATEGORY; k++) {
      const h = hash32(hash32(s.seed ^ 0xb71ef, day), cats.indexOf(cid) * 131 + k * 17 + 3);
      const rng = createRng(h);
      const used = new Set(list.filter((b) => b.category === cid).map((b) => b.persona));
      const order = PERSONA_IDS.filter((p) => !used.has(p));
      const start = h % Math.max(1, order.length);
      let made: Brief | null = null;
      for (let pi = 0; pi < order.length && !made; pi++) {
        const persona = order[(start + pi) % order.length]!;
        const liked = TAGS[g].filter((t) => (t.appeal[persona] ?? 0) > 0);
        let best: { score: number; a: string; b: string; va: number; vb: number } | null = null;
        for (let n = 0; n < 50; n++) {
          const picks: Picks = { base: base[rng.int(0, base.length - 1)]!.id, season: season[rng.int(0, season.length - 1)]!.id, method: method[rng.int(0, method.length - 1)]!.id };
          if (special.length > 0 && rng.chance(0.4)) picks.special = special[rng.int(0, special.length - 1)]!.id;
          const totals = tagTotals(picks);
          if (Object.values(totals).some((v) => v > EXCESS_TAG)) continue;
          const have = liked.map((t) => ({ id: t.id, v: totals[t.id] ?? 0, a: t.appeal[persona] ?? 0 })).filter((x) => x.v >= 2).sort((x, y) => y.a * Math.min(3, y.v) - x.a * Math.min(3, x.v));
          if (have.length < 2) continue;
          const [x, y] = [have[0]!, have[1]!];
          const score = x.a * Math.min(3, x.v) + y.a * Math.min(3, y.v);
          if (!best || score > best.score) best = { score, a: x.id, b: y.id, va: Math.min(3, x.v), vb: Math.min(3, y.v) };
        }
        if (!best) continue;
        made = {
          id: nextId(s, "brf"),
          group: g,
          category: cid,
          persona,
          title: `${PERSONA_BY_ID[persona].name}想要${TAG_BY_ID[g][best.a]!.name}又${TAG_BY_ID[g][best.b]!.name}的${WORKSHOP_INFO[g].noun}`,
          want: { [best.a]: best.va, [best.b]: best.vb },
          expireTick: s.tick + BRIEF_TTL_DAYS * TICKS_PER_DAY,
        };
      }
      if (made) list.push(made);
    }
  }
  ws.briefs = list;
}
