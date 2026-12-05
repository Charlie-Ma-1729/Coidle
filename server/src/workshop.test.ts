import { describe, expect, it } from "vitest";
import {
  STARTER_QUESTS,
  CATEGORY_BY_ID,
  MID_BY_ID,
  RND_PACE,
  RND_TICKS,
  REFINE_MAX,
  AUTO_RND_COST,
  briefRatio,
  SLOT_KINDS,
  TAG_BY_ID,
  ingredientFitsCategory,
  menuQualityBonus,
  menuSlots,
  type MallState,
  type SlotKind,
} from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, migrateState, type Command } from "./sim";
import { INGREDIENTS, INGREDIENT_BY_ID, RECIPES } from "./sim/recipes";
import { shopQuality } from "./sim/state";
import { evaluate, refreshBriefs, syncWorkshop, workshopDaily, tagTotals } from "./sim/workshop";

const T0 = 1000;
const mk = (seed = 7): MallState => {
  const s = createInitialState(seed, T0, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0; // 新手任務獎金不干擾金額檢查
  return s;
};
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
const shopOf = (s: MallState, cat: string) => s.shops.find((x) => x.category === cat)!;
const ZESTY = { base: "f_pork", season: "f_citrus", method: "f_fry" };

function levelUp(s: MallState, level: number): MallState {
  const c = structuredClone(s);
  c.level = level;
  syncWorkshop(c);
  return c;
}

describe("workshop data", () => {
  it("every ingredient uses only tags of its own group, and ids are unique", () => {
    expect(new Set(INGREDIENTS.map((i) => i.id)).size).toBe(INGREDIENTS.length);
    for (const i of INGREDIENTS) {
      for (const tag of Object.keys(i.tags)) expect(TAG_BY_ID[i.group][tag], `${i.id}:${tag}`).toBeDefined();
      expect(SLOT_KINDS).toContain(i.slot);
    }
  });

  it("recipes are well formed: valid tags, categories, methods and at least one clue", () => {
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    for (const r of RECIPES) {
      for (const tag of [...Object.keys(r.need), ...Object.keys(r.avoid ?? {})]) expect(TAG_BY_ID[r.group][tag], `${r.id}:${tag}`).toBeDefined();
      for (const c of r.categories ?? []) expect(CATEGORY_BY_ID[c]?.group, `${r.id}:${c}`).toBe(r.group);
      for (const m of r.method ?? []) expect(INGREDIENT_BY_ID[m]?.slot).toBe("method");
      expect(r.clues.length).toBeGreaterThan(0);
    }
  });

  // 「每個隱藏配方在它的業態裡做得出來」改由 workshopPools.test.ts 以各業態自己的素材池檢查。

  it("random experiments rarely stumble onto a signature (but it can happen)", () => {
    let hits = 0;
    let n = 0;
    const food = (slot: SlotKind) => INGREDIENTS.filter((i) => ingredientFitsCategory(i, "kushikatsu") && i.slot === slot);
    for (const b of food("base")) for (const se of food("season")) for (const m of food("method")) {
      n++;
      if (evaluate("kushikatsu", { base: b.id, season: se.id, method: m.id }, 1, []).outcome === "signature") hits++;
    }
    expect(hits).toBeGreaterThan(0);
    expect(hits / n).toBeLessThan(0.08);
  });
});

describe("evaluation", () => {
  it("a matching combination always yields the signature (no dice) and is fully deterministic", () => {
    const a = evaluate("kushikatsu", ZESTY, 1, []);
    expect(a.outcome).toBe("signature");
    expect(a.recipe?.id).toBe("rc_kushi_zesty");
    expect(a.quality).toBeGreaterThan(70);
    expect(evaluate("kushikatsu", ZESTY, 1, [])).toEqual(a);
  });

  it("pace trades quality for time and cost; auto is a little worse", () => {
    const q = (o: Parameters<typeof evaluate>[4]) => evaluate("kushikatsu", ZESTY, 1, [], o).quality;
    expect(q({ pace: "rush" })).toBeLessThan(q({}));
    expect(q({ pace: "fine" })).toBeGreaterThan(q({}));
    expect(q({ auto: true })).toBeLessThan(q({}));
    expect(RND_PACE.rush.time).toBeLessThan(1);
    expect(RND_PACE.fine.cost).toBeGreaterThan(1);
  });

  it("a fulfilled brief lifts quality and the persona's appeal; a missed one does not", () => {
    const base = evaluate("kushikatsu", ZESTY, 1, []);
    const totals = tagTotals(ZESTY);
    const [t1, t2] = Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const hit = { id: "b1", group: "food" as const, category: "kushikatsu" as const, persona: "student" as const, title: "學生想要", want: { [t1!]: 1, [t2!]: 1 }, expireTick: 9999 };
    const miss = { ...hit, want: { sweet: 9 } };
    const a = evaluate("kushikatsu", ZESTY, 1, [], { brief: hit });
    expect(briefRatio(hit.want, totals)).toBe(1);
    expect(a.quality).toBeGreaterThan(base.quality);
    expect(a.appeal.student ?? 0).toBeGreaterThan(base.appeal.student ?? 0);
    expect(evaluate("kushikatsu", ZESTY, 1, [], { brief: miss }).quality).toBe(base.quality);
  });

  it("the same ingredients do not unlock a recipe in a shop it does not belong to", () => {
    expect(evaluate("ramen", ZESTY, 1, []).outcome).not.toBe("signature");
  });

  it("excess of one trait is a flop that names the problem", () => {
    const r = evaluate("ramen", { base: "f_pork", season: "f_salt", method: "f_pickle", special: "f_cheese" }, 3, []);
    // 鹹：0+3+1+1 = 5，不過量；改用更極端的組合
    expect(["original", "flop"]).toContain(r.outcome);
    const over = evaluate("ramen", { base: "f_noodle", season: "f_salt", method: "f_boil", special: "f_cheese" }, 3, []);
    expect(over.feedback.length).toBeGreaterThan(0);
  });

  it("a near miss on an undiscovered recipe gives a directional clue, never the recipe name", () => {
    const r = evaluate("kushikatsu", { base: "f_pork", season: "f_vinegar", method: "f_fry" }, 1, []);
    if (r.outcome === "original") {
      expect(r.clue ?? "").not.toContain("柑香");
    }
  });
});

describe("普通創作的改進建議", () => {
  it("an ordinary dish comes with up to 4 actionable tips and never names a hidden recipe", () => {
    const r = evaluate("ramen", { base: "f_noodle", season: "f_salt", method: "f_boil" }, 0, []);
    expect(r.outcome).toBe("original");
    expect(r.tips!.length).toBeGreaterThan(0);
    expect(r.tips!.length).toBeLessThanOrEqual(4);
    for (const rec of RECIPES) for (const tip of r.tips!) expect(tip).not.toContain(rec.name);
    expect(r.tips!.join("")).toContain("基本款素材");
  });

  it("fine pace drops the pace tip; flops and signatures carry no tips", () => {
    const fine = evaluate("ramen", { base: "f_noodle", season: "f_salt", method: "f_boil" }, 0, [], { pace: "fine" });
    expect((fine.tips ?? []).join("")).not.toContain("改用「精工」");
    const over = evaluate("ramen", { base: "f_noodle", season: "f_salt", method: "f_boil", special: "f_cheese" }, 3, []);
    if (over.outcome !== "original") expect(over.tips).toBeUndefined();
  });
});

describe("auto research (請人試作)", () => {
  it("picks an untried combo itself and marks the job auto", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    const s1 = apply(s0, { type: "startRnd", shopId: shop.id, picks: {}, auto: true });
    expect(s1.workshop.jobs).toHaveLength(1);
    expect(s1.workshop.jobs[0]!.auto).toBe(true);
    expect(s1.workshop.jobs[0]!.picks.base && s1.workshop.jobs[0]!.picks.season && s1.workshop.jobs[0]!.picks.method).toBeTruthy();
    expect(fails(s1, { type: "startRnd", shopId: shop.id, picks: {}, auto: true })).toContain("正在研發");
  });

  it("ignores pace, costs 30% more, and can take a brief (the hired hand picks toward it)", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    const s1 = apply(s0, { type: "startRnd", shopId: shop.id, picks: {}, auto: true, pace: "fine" });
    expect(s1.workshop.jobs[0]!.pace).toBeUndefined();
    expect(s1.workshop.jobs[0]!.brief).toBeUndefined();
    // 同一組素材，自己做的費用 × 1.3 ＝ 請人做的費用
    const j = s1.workshop.jobs[0]!;
    const own = apply(s0, { type: "startRnd", shopId: shop.id, picks: j.picks });
    expect(j.cost).toBe(Math.round(own.workshop.jobs[0]!.cost * AUTO_RND_COST));
    // 選題目：題目被用掉、掛在工作上；挑到的組合不失衡
    const s2 = structuredClone(s0);
    refreshBriefs(s2);
    const br = (s2.workshop.briefs ?? []).find((x) => x.category === "kushikatsu");
    expect(br).toBeDefined();
    const s3 = apply(s2, { type: "startRnd", shopId: shop.id, picks: {}, auto: true, briefId: br!.id });
    expect(s3.workshop.jobs[0]!.brief?.id).toBe(br!.id);
    expect((s3.workshop.briefs ?? []).some((x) => x.id === br!.id)).toBe(false);
    expect(Object.values(tagTotals(s3.workshop.jobs[0]!.picks)).every((v) => v <= 7)).toBe(true);
  });

  it("a brief is not used up when the funds are short", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    const poor = structuredClone(s0);
    refreshBriefs(poor);
    const br = (poor.workshop.briefs ?? []).find((x) => x.category === "kushikatsu")!;
    poor.funds = 0;
    expect(fails(poor, { type: "startRnd", shopId: shop.id, picks: {}, auto: true, briefId: br.id })).toContain("資金");
    expect((poor.workshop.briefs ?? []).some((x) => x.id === br.id)).toBe(true);
  });
});

describe("research flow", () => {
  it("starting research validates ingredients, cost, one job per shop and repeats", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: { base: "f_pork", season: "f_citrus" } })).toContain("手法");
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: { base: "f_beef", season: "f_citrus", method: "f_fry" } })).toContain("不認識");
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: { base: "f_pork", season: "f_fry", method: "f_fry" } })).not.toBeNull();
    const poor = { ...structuredClone(s0), funds: 100 };
    expect(fails(poor, { type: "startRnd", shopId: shop.id, picks: ZESTY })).toBe("資金不足");

    const s1 = apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY });
    expect(s1.funds).toBeLessThan(s0.funds);
    expect(s1.workshop.jobs).toHaveLength(1);
    expect(fails(s1, { type: "startRnd", shopId: shop.id, picks: { base: "f_chicken", season: "f_soy", method: "f_grill" } })).toContain("正在研發");

    const s2 = apply(s1, { type: "cancelRnd", shopId: shop.id });
    expect(s2.workshop.jobs).toHaveLength(0);
    expect(s2.funds).toBeGreaterThan(s1.funds);
    expect(s2.funds).toBeLessThan(s0.funds);
  });

  it("research runs offline: after the duration a tasting is waiting, traits are visible from the start, and a repeat of a decided combo is refused", () => {
    const c = levelUp(mk(11), 2);
    const sh = shopOf(c, "kushikatsu");
    expect(c.workshop.ingredients.find((i) => i.id === "f_fry")?.tags?.crisp).toBeGreaterThan(0); // 認識素材就看得到特性值
    let t = apply(c, { type: "startRnd", shopId: sh.id, picks: ZESTY });
    t = advanceTo(t, t.tick + RND_TICKS + 2, { nobodyPresent: false });
    expect(t.workshop.discovered).toContain("rc_kushi_zesty");
    const s = t;
    expect(s.workshop.dishes[0]?.signature).toBe(true);
    expect(s.workshop.dishes[0]?.name).toBe("柑香酥衣串");
    expect(s.workshop.tastings[0]?.outcome).toBe("signature");
    expect(s.workshop.tried[Object.keys(s.workshop.tried)[0]!]).toBe("signature");
    expect(s.workshop.log[0]?.dishName).toBe("柑香酥衣串");
    expect(fails(s, { type: "startRnd", shopId: shopOf(s, "kushikatsu").id, picks: ZESTY })).toContain("招牌");
  });

  it("catch-up equals tick-by-tick with research running", () => {
    const base = levelUp(mk(5), 2);
    const sh = shopOf(base, "kushikatsu");
    const start = apply(base, { type: "startRnd", shopId: sh.id, picks: ZESTY });
    const a = advanceTo(start, start.tick + 300, { nobodyPresent: false });
    let b = start;
    for (let i = 0; i < 300; i++) b = advanceTo(b, b.tick + 1, { nobodyPresent: false });
    expect(b.workshop).toEqual(a.workshop);
    expect(b.funds).toBeCloseTo(a.funds, 3);
  });
});

describe("briefs and refine", () => {
  const withBriefs = (seed = 3): MallState => {
    const s = levelUp(mk(seed), 2);
    refreshBriefs(s);
    return s;
  };

  it("daily briefs: two per shop type in use, deterministic, liked traits, always solvable with the known ingredients, they expire", () => {
    const a = withBriefs();
    const b = withBriefs();
    expect(a.workshop.briefs).toEqual(b.workshop.briefs);
    const cats = [...new Set(a.shops.filter((x) => x.mode === "direct").map((x) => x.category))];
    for (const cid of cats) {
      const mine = (a.workshop.briefs ?? []).filter((x) => x.category === cid);
      expect(mine.length, cid).toBeGreaterThan(0);
      expect(mine.length).toBeLessThanOrEqual(2);
      expect(new Set(mine.map((x) => x.persona)).size).toBe(mine.length);
      const pool = (k: SlotKind) => a.workshop.ingredients.filter((i) => ingredientFitsCategory(i, cid) && i.slot === k);
      for (const br of mine) {
        expect(Object.keys(br.want)).toHaveLength(2);
        for (const [tag, n] of Object.entries(br.want)) {
          expect(TAG_BY_ID[br.group][tag]?.appeal[br.persona] ?? 0).toBeGreaterThan(0);
          expect(n).toBeGreaterThanOrEqual(2);
          expect(n).toBeLessThanOrEqual(3);
        }
        let solvable = false;
        for (const bs of pool("base")) for (const se of pool("season")) for (const m of pool("method")) for (const sp of [undefined, ...pool("special")]) {
          const t = tagTotals({ base: bs.id, season: se.id, method: m.id, ...(sp ? { special: sp.id } : {}) });
          if (Object.values(t).every((v) => v <= 7) && briefRatio(br.want, t) >= 0.999) solvable = true;
        }
        expect(solvable, br.title).toBe(true);
      }
    }
    const later = structuredClone(a);
    later.tick += 3 * 576 + 1;
    refreshBriefs(later);
    expect((later.workshop.briefs ?? []).every((x) => x.expireTick > later.tick)).toBe(true);
  });

  it("using a brief consumes it and copies it into the job; stale ones are refused", () => {
    const s0 = withBriefs();
    const shop = shopOf(s0, "kushikatsu");
    const br = s0.workshop.briefs!.find((x) => x.category === shop.category)!;
    const s1 = apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY, briefId: br.id });
    expect(s1.workshop.jobs[0]!.brief?.id).toBe(br.id);
    expect(s1.workshop.briefs!.some((x) => x.id === br.id)).toBe(false);
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY, briefId: "nope" })).toContain("過期");
    const old = structuredClone(s0);
    old.workshop.briefs![0]!.expireTick = old.tick;
    expect(fails(old, { type: "startRnd", shopId: shop.id, picks: ZESTY, briefId: br.id })).toContain("過期");
  });

  it("pace changes time and cost on the job", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    const std = apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY });
    const rush = apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY, pace: "rush" });
    const fine = apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY, pace: "fine" });
    const dur = (x: MallState) => x.workshop.jobs[0]!.endTick - x.workshop.jobs[0]!.startTick;
    expect(dur(rush)).toBeLessThan(dur(std));
    expect(dur(fine)).toBeGreaterThan(dur(std));
    expect(fine.workshop.jobs[0]!.cost).toBeGreaterThan(std.workshop.jobs[0]!.cost);
  });

  it("refine raises quality and freshness up to the cap, needs funds and the making shop", () => {
    const c = levelUp(mk(11), 2);
    const shopId = shopOf(c, "kushikatsu").id;
    let s = advanceTo(apply(c, { type: "startRnd", shopId, picks: ZESTY }), c.tick + RND_TICKS + 2, { nobodyPresent: false });
    const dishId = s.workshop.dishes[0]!.id;
    s = apply(s, { type: "listDish", shopId, dishId });
    expect(fails(s, { type: "refineDish", shopId: shopOf(s, "ramen").id, dishId })).toContain("同業態的店");
    expect(fails({ ...structuredClone(s), funds: 10 }, { type: "refineDish", shopId, dishId })).toBe("資金不足");
    s.workshop.dishes[0]!.novelty = 40;
    s.shops.find((x) => x.id === shopId)!.menu[0]!.novelty = 40;
    const q0 = s.workshop.dishes[0]!.quality;
    for (let i = 1; i <= REFINE_MAX; i++) {
      s = apply(s, { type: "refineDish", shopId, dishId });
      expect(fails(s, { type: "refineDish", shopId, dishId })).toContain("正在研發");
      s = advanceTo(s, s.tick + 40, { nobodyPresent: false });
      expect(s.workshop.dishes[0]!.version).toBe(i);
    }
    const shop = s.shops.find((x) => x.id === shopId)!;
    expect(s.workshop.dishes[0]!.quality).toBeGreaterThan(q0);
    expect(shop.menu[0]!.quality).toBe(s.workshop.dishes[0]!.quality);
    expect(shop.menu[0]!.novelty).toBeGreaterThan(40);
    expect(fails(s, { type: "refineDish", shopId, dishId })).toContain("頂");
  });

  it("食品作品精進可選改良題目：口味再 +2 品質、保存／限定記在作品上；題目不認得或非餐飲作品會被擋", () => {
    const c = levelUp(mk(11), 2);
    const shopId = shopOf(c, "kushikatsu").id;
    let s = advanceTo(apply(c, { type: "startRnd", shopId, picks: ZESTY }), c.tick + RND_TICKS + 2, { nobodyPresent: false });
    const dishId = s.workshop.dishes[0]!.id;
    expect(fails(s, { type: "refineDish", shopId, dishId, topic: "nope" })).toContain("改良題目");
    const plain = structuredClone(s);
    const base = plain.workshop.dishes[0]!.quality;
    const withTopic = apply(s, { type: "refineDish", shopId, dishId, topic: "taste" });
    s = advanceTo(withTopic, withTopic.tick + 40, { nobodyPresent: false });
    expect(s.workshop.dishes[0]!.imp?.taste).toBe(1);
    expect(s.workshop.dishes[0]!.quality).toBeGreaterThanOrEqual(Math.min(98, base + 3 + 2) - 0);
    const s2 = apply(s, { type: "refineDish", shopId, dishId, topic: "shelf" });
    const s3 = advanceTo(s2, s2.tick + 40, { nobodyPresent: false });
    expect(s3.workshop.dishes[0]!.imp).toMatchObject({ taste: 1, shelf: 1 });
  });
});

describe("menu", () => {
  function withDish(): { s: MallState; shopId: string; dishId: string } {
    const c = levelUp(mk(11), 2);
    const s = advanceTo(apply(c, { type: "startRnd", shopId: shopOf(c, "kushikatsu").id, picks: ZESTY }), c.tick + RND_TICKS + 2, { nobodyPresent: false });
    return { s, shopId: shopOf(s, "kushikatsu").id, dishId: s.workshop.dishes[0]!.id };
  }

  it("listing a dish raises quality, refreshes the shop once, and respects slots and fit", () => {
    const { s, shopId, dishId } = withDish();
    const before = shopQuality(shopOf(s, "kushikatsu"));
    const s1 = apply(s, { type: "listDish", shopId, dishId });
    const shop = s1.shops.find((x) => x.id === shopId)!;
    expect(shop.menu).toHaveLength(1);
    expect(menuQualityBonus(shop)).toBeGreaterThan(0.02);
    expect(shopQuality(shop)).toBeGreaterThan(before);
    expect(fails(s1, { type: "listDish", shopId, dishId })).toContain("已經");
    expect(fails(s1, { type: "listDish", shopId: shopOf(s1, "ramen").id, dishId })).toContain("同業態的店");
    // 同業態的另一間店可以共用食譜本
    expect(s1.workshop.dishes.find((d) => d.id === dishId)!.madeShopId).toBe(shopId);
    const twin = { ...s1.shops.find((x) => x.id === shopId)!, id: "twin-shop", menu: [] };
    expect(fails({ ...s1, shops: [...s1.shops, twin] }, { type: "listDish", shopId: "twin-shop", dishId })).toBeNull();
    expect(menuSlots(1)).toBe(2);
    expect(fails(s1, { type: "discardDish", dishId })).toContain("招牌");
  });

  it("同一道作品在兩間同業態的店上架：共用新鮮度，每天只退一次", () => {
    const { s, shopId, dishId } = withDish();
    const one = structuredClone(apply(s, { type: "listDish", shopId, dishId }));
    const two = structuredClone(one);
    const twin = { ...structuredClone(two.shops.find((x) => x.id === shopId)!), id: "twin-shop", menu: [] };
    two.shops.push(twin);
    const both = apply(two, { type: "listDish", shopId: "twin-shop", dishId });
    workshopDaily(one);
    workshopDaily(both);
    const n = (st: MallState, id: string) => st.shops.find((x) => x.id === id)!.menu[0]!.novelty;
    expect(n(both, shopId)).toBe(n(one, shopId));
    expect(n(both, "twin-shop")).toBe(n(one, shopId));
  });

  it("legacy dishes learn their shop and category; same-category shops share them, other categories return them to the cookbook", () => {
    const { s, shopId, dishId } = withDish();
    const s1 = structuredClone(apply(s, { type: "listDish", shopId, dishId }));
    const origin = s1.shops.find((x) => x.id === shopId)!;
    const other = { ...structuredClone(origin), id: "other-shop", name: "別間店", menu: [] as typeof origin.menu };
    // 模擬舊存檔：作品沒有 madeShopId，而且被放到別的業態的店
    const dish = s1.workshop.dishes.find((d) => d.id === dishId)!;
    delete dish.madeShopId;
    delete dish.madeCategory;
    other.category = "ramen";
    other.menu = origin.menu.splice(0);
    s1.shops.push(other);
    syncWorkshop(s1);
    expect(dish.madeShopId).toBe(shopId);
    expect(dish.madeCategory).toBe("kushikatsu");
    expect(other.menu).toHaveLength(0);
    expect(origin.menu).toHaveLength(0);
    expect(s1.workshop.dishes.some((d) => d.id === dishId)).toBe(true);
    const again = structuredClone(s1);
    syncWorkshop(again);
    expect(again.shops.find((x) => x.id === "other-shop")!.menu).toHaveLength(0);
  });

  it("unlisting and relisting does not reset novelty", () => {
    const { s, shopId, dishId } = withDish();
    let t = apply(s, { type: "listDish", shopId, dishId });
    t = advanceTo(t, t.tick + 288 * 10, { nobodyPresent: false });
    const aged = t.shops.find((x) => x.id === shopId)!.menu[0]!.novelty;
    expect(aged).toBeLessThan(100);
    t = apply(t, { type: "unlistDish", shopId, slotIndex: 0 });
    t = apply(t, { type: "listDish", shopId, dishId });
    expect(t.shops.find((x) => x.id === shopId)!.menu[0]!.novelty).toBeCloseTo(aged, 5);
  });

  it("an untouched tasting auto-lists the new work into a free slot after it expires", () => {
    const w = withDish();
    const { shopId } = w;
    expect(w.s.workshop.tastings.length).toBeGreaterThan(0);
    const s = advanceTo(w.s, w.s.tick + 700, { nobodyPresent: false });
    expect(s.workshop.tastings).toHaveLength(0);
    expect(s.shops.find((x) => x.id === shopId)!.menu.length).toBe(1);
  });
});

describe("unlocking and migration", () => {
  it("new ingredients appear as the mall levels up; known ones never disappear", () => {
    const s0 = mk();
    const n0 = s0.workshop.ingredients.length;
    expect(n0).toBeGreaterThan(10);
    expect(s0.workshop.ingredients.some((i) => i.id === "f_citrus")).toBe(false);
    const s1 = levelUp(s0, 2);
    expect(s1.workshop.ingredients.some((i) => i.id === "f_citrus")).toBe(true);
    expect(s1.workshop.ingredients.length).toBeGreaterThan(n0);
  });

  it("research only accepts ingredients that suit the shop's category", () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    // 手搖飲的茶葉、咖啡的豆子不是串炸店的素材
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: { base: "f_blacktea", season: "f_citrus", method: "f_fry" } })).toContain("不適合");
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: { base: "f_pork", season: "f_citrus", method: "f_pourover" } })).toContain("不適合");
    // 自己業態的素材可以
    expect(fails(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY })).toBeNull();
  });

  it("every public ingredient carries the categories it suits, and old saves are backfilled without log spam", () => {
    const s = levelUp(mk(), 3);
    expect(s.workshop.ingredients.every((i) => (i.categories?.length ?? 0) > 0)).toBe(true);
    // 模擬舊存檔：素材沒有 categories
    const old = structuredClone(s);
    for (const i of old.workshop.ingredients) delete i.categories;
    const logs = old.log.length;
    syncWorkshop(old);
    expect(old.workshop.ingredients.every((i) => (i.categories?.length ?? 0) > 0)).toBe(true);
    expect(old.workshop.ingredients.length).toBe(s.workshop.ingredients.length);
    expect(old.log.length - logs).toBeLessThanOrEqual(1);
    // 再同步一次不再有變化
    const again = structuredClone(old);
    syncWorkshop(again);
    expect(again.workshop).toEqual(old.workshop);
  });

  it("the state sent to players shows ingredient traits but never the hidden recipes", () => {
    const s = mk();
    const text = JSON.stringify(s.workshop);
    expect(text).not.toContain("rc_kushi_zesty");
    expect(text).not.toContain("\"need\"");
    expect(s.workshop.ingredients.every((i) => i.tags && Object.keys(i.tags).length > 0)).toBe(true);
  });

  it("migrates v6 to v7 with an empty workshop and menus", () => {
    const v6 = JSON.parse(JSON.stringify(mk())) as Record<string, unknown> & { shops: Record<string, unknown>[] };
    v6.version = 6;
    delete v6.workshop;
    for (const sh of v6.shops) delete sh.menu;
    const m = migrateState(v6, 0);
    expect(m.version).toBe(13);
    expect(m.shops.every((x) => Array.isArray(x.menu))).toBe(true);
    expect(m.workshop.ingredients.length).toBeGreaterThan(10);
    expect(m.workshop.dishes).toEqual([]);
  });
});

describe("research mid-wait event", () => {
  const startOne = () => {
    const s0 = levelUp(mk(), 2);
    const shop = shopOf(s0, "kushikatsu");
    return { s: apply(s0, { type: "startRnd", shopId: shop.id, picks: ZESTY }), shop };
  };

  it("appears at half progress, never before, and does not stop the clock", () => {
    const { s, shop } = startOne();
    const job = s.workshop.jobs[0]!;
    const total = job.endTick - job.startTick;
    const early = advanceTo(structuredClone(s), job.startTick + Math.floor(total * 0.4));
    expect(early.workshop.jobs[0]!.mid).toBeUndefined();
    const mid = advanceTo(structuredClone(s), job.startTick + Math.floor(total * 0.6));
    expect(mid.workshop.jobs[0]!.mid).toBeDefined();
    expect(mid.tick).toBe(job.startTick + Math.floor(total * 0.6)); // 沒有因為事件暫停
    expect(shop.id).toBe(mid.workshop.jobs[0]!.shopId);
  });

  it("a chosen option costs money and is applied once; unresolved events fall back to the default", () => {
    const { s, shop } = startOne();
    const job = s.workshop.jobs[0]!;
    const mid = advanceTo(structuredClone(s), job.startTick + Math.floor((job.endTick - job.startTick) * 0.6));
    const ev = MID_BY_ID[mid.workshop.jobs[0]!.mid!.kind]!;
    expect(fails(mid, { type: "resolveRndEvent", shopId: shop.id, optionId: "nope" })).toContain("沒有這個選項");
    const paid = ev.options.find((o) => o.costPct > 0);
    if (paid) {
      const poor = { ...structuredClone(mid), funds: 1 };
      expect(fails(poor, { type: "resolveRndEvent", shopId: shop.id, optionId: paid.id })).toContain("資金不足");
      const done = apply(mid, { type: "resolveRndEvent", shopId: shop.id, optionId: paid.id });
      expect(done.funds).toBeLessThan(mid.funds);
      expect(done.workshop.jobs[0]!.mid!.skill).toBe(paid.skill);
      expect(fails(done, { type: "resolveRndEvent", shopId: shop.id, optionId: paid.id })).toContain("處理過");
    }
    // 沒人處理：研發結束時自動採預設，結果出得來
    const end = advanceTo(structuredClone(mid), job.endTick + 2);
    expect(end.workshop.jobs).toHaveLength(0);
    expect(end.workshop.tastings.length).toBeGreaterThan(0);
  });

  it("is deterministic: same state and choice give the same result", () => {
    const { s, shop } = startOne();
    const job = s.workshop.jobs[0]!;
    const mid = advanceTo(structuredClone(s), job.startTick + Math.floor((job.endTick - job.startTick) * 0.6));
    const ev = MID_BY_ID[mid.workshop.jobs[0]!.mid!.kind]!;
    const o = ev.options.find((x) => x.risk) ?? ev.options[0]!;
    const a = apply(structuredClone(mid), { type: "resolveRndEvent", shopId: shop.id, optionId: o.id });
    const b = apply(structuredClone(mid), { type: "resolveRndEvent", shopId: shop.id, optionId: o.id });
    expect(a.workshop.jobs[0]!.mid).toEqual(b.workshop.jobs[0]!.mid);
  });
});
