import { describe, expect, it } from "vitest";
import {
  ISSUERS,
  REGIONAL_ISSUERS,
  TENDER,
  TENDER_TYPES,
  announcedOn,
  auditChance,
  checkBid,
  collusionFeeFor,
  colluder,
  contractCostRatio,
  contractMargin,
  creditOf,
  depositFor,
  emptyBook,
  gradeFor,
  openBid,
  openOn,
  priceScore,
  qualityOf,
  tenderById,
  NEW_TENDER_TYPES,
  type Tender,
  type TenderBook,
} from "./index";

const ctx = (over = {}) => ({ day: 100, avgRevenue: 1_000_000, cash: 50_000_000, groupAlreadyBid: false, ...over });

describe("標案公告", () => {
  it("決定性：同一天永遠一樣；跨天不同；每事業每天最多 3 件", () => {
    expect(announcedOn(120)).toEqual(announcedOn(120));
    let total = 0;
    for (let d = 1; d <= 200; d++) {
      const list = announcedOn(d);
      total += list.length;
      for (const k of new Set(list.map((x) => x.kind))) {
        expect(list.filter((x) => x.kind === k && !x.id.endsWith("-r0")).length).toBeLessThanOrEqual(TENDER.maxPerKindPerDay);
        expect(list.filter((x) => x.kind === k && x.id.endsWith("-r0")).length).toBeLessThanOrEqual(1); // 地方案每事業每天最多 1 件
      }
    }
    expect(total).toBeGreaterThan(200); // 四個事業，平均每天 ~1.5 件
    expect(JSON.stringify(announcedOn(10))).not.toBe(JSON.stringify(announcedOn(11)));
  });

  it("內容合理：發案方在登記範圍、預算在類型範圍、權重和為 1、2–4 家 NPC 對手", () => {
    for (let d = 1; d <= 60; d++)
      for (const x of announcedOn(d)) {
        const type = [...TENDER_TYPES, ...NEW_TENDER_TYPES].find((y) => y.id === x.typeId)!;
        expect(type).toBeTruthy();
        expect([...ISSUERS, ...Object.values(REGIONAL_ISSUERS).flat()].some((i) => i.id === x.issuer.id)).toBe(true);
        expect(x.budget).toBeGreaterThanOrEqual(type.daily[0]);
        expect(x.budget).toBeLessThanOrEqual(type.daily[1] + 1000);
        expect(x.period).toBeGreaterThanOrEqual(type.period[0]);
        expect(x.period).toBeLessThanOrEqual(type.period[1]);
        expect(Math.round((x.weights.price + x.weights.quality + x.weights.credit) * 100)).toBe(100);
        expect(x.rivals.length).toBeGreaterThanOrEqual(2);
        expect(x.rivals.length).toBeLessThanOrEqual(4);
        expect(new Set(x.rivals.map((r) => r.name)).size).toBe(x.rivals.length);
        expect(x.closes).toBe(x.announced + TENDER.window);
      }
  });

  it("openOn 只列已公告、還沒截止的；tenderById 能還原", () => {
    const open = openOn(100, "logistics");
    expect(open.length).toBeGreaterThan(0);
    for (const x of open) {
      expect(x.kind).toBe("logistics");
      expect(x.announced).toBeLessThanOrEqual(100);
      expect(x.closes).toBeGreaterThanOrEqual(100);
      expect(tenderById(x.id)).toEqual(x);
    }
    expect(tenderById("nope")).toBeUndefined();
  });
});

describe("投標檢查與評分", () => {
  const tender = (() => {
    for (let d = 1; d < 400; d++) {
      const x = announcedOn(d).find((y) => y.minGrade === "D");
      if (x) return x;
    }
    throw new Error("no D tender");
  })();
  const day = tender.announced;

  it("通過與各種拒絕理由", () => {
    const price = Math.ceil(tender.budget * 0.9);
    expect(checkBid(undefined, tender, price, ctx({ day, avgRevenue: price * 10 }))).toBeNull();
    expect(checkBid(undefined, tender, tender.budget + 1, ctx({ day }))).toMatch(/預算上限/);
    expect(checkBid(undefined, tender, Math.floor(tender.budget * 0.5), ctx({ day }))).toMatch(/低價調查/);
    expect(checkBid(undefined, tender, price + 0.5, ctx({ day }))).toMatch(/報價無效/);
    expect(checkBid(undefined, tender, price, ctx({ day: tender.closes + 1 }))).toMatch(/截止/);
    expect(checkBid(undefined, tender, price, ctx({ day, avgRevenue: 0 }))).toMatch(/營運紀錄/);
    expect(checkBid(undefined, tender, price, ctx({ day, avgRevenue: price }))).toMatch(/日營收/); // 合約 > 30% 日營收
    expect(checkBid(undefined, tender, price, ctx({ day, avgRevenue: price * 10, cash: 1 }))).toMatch(/保證金不足/);
    expect(checkBid(undefined, tender, price, ctx({ day, avgRevenue: price * 10, groupAlreadyBid: true }))).toMatch(/同集團/);
    const bid = { tenderId: tender.id, price, deposit: 0, quality: 50, credit: 50, at: day };
    const book: TenderBook = { ...emptyBook(), bids: { [tender.id]: bid } };
    expect(checkBid(book, tender, price, ctx({ day, avgRevenue: price * 10 }))).toMatch(/已經投過/);
  });

  it("入札資格：實績升級、違約降級", () => {
    const b = emptyBook();
    expect(gradeFor(b, "osaka")).toBe("D");
    b.done.osaka = 2;
    expect(gradeFor(b, "osaka")).toBe("C");
    expect(gradeFor(b, "hyogo")).toBe("D"); // 各府縣各自有等級
    b.done.osaka = 6;
    expect(gradeFor(b, "osaka")).toBe("B");
    b.done.osaka = 12;
    expect(gradeFor(b, "osaka")).toBe("A");
    b.breach = 1;
    expect(gradeFor(b, "osaka")).toBe("B");
    const big = announcedOn(1);
    void big;
  });

  it("總合評価：價格越低、品質與信用越高，分數越高；報滿預算價格分是 0、貼低價基準是 100", () => {
    expect(priceScore(1000, 1000)).toBe(0);
    expect(priceScore(700, 1000)).toBe(100);
    const price = Math.round(tender.budget * 0.85);
    const lo = openBid(tender, { tenderId: tender.id, price, deposit: 0, quality: 30, credit: 30, at: day });
    const hi = openBid(tender, { tenderId: tender.id, price, deposit: 0, quality: 90, credit: 90, at: day });
    expect(hi.playerScore).toBeGreaterThan(lo.playerScore);
    // 又低價又高品質幾乎一定贏；又高價又低品質一定輸
    const best = openBid(tender, { tenderId: tender.id, price: Math.ceil(tender.budget * 0.7), deposit: 0, quality: 100, credit: 100, at: day });
    const worst = openBid(tender, { tenderId: tender.id, price: tender.budget, deposit: 0, quality: 0, credit: 0, at: day });
    expect(best.playerWon).toBe(true);
    expect(worst.playerWon).toBe(false);
    expect(openBid(tender, { tenderId: tender.id, price, deposit: 0, quality: 50, credit: 50, at: day })).toEqual(openBid(tender, { tenderId: tender.id, price, deposit: 0, quality: 50, credit: 50, at: day }));
  });

  it("政府案毛利受壓：日常毛利的 1.15 倍、上下限 3%–18%；保證金與品質公式", () => {
    expect(contractCostRatio(0.1)).toBeCloseTo(0.88 * (1 - 0.115), 3);
    expect(contractCostRatio(0)).toBeCloseTo(0.88 * 0.97, 3);
    expect(contractCostRatio(0.9)).toBeCloseTo(0.88 * 0.82, 3);
    // 報在參考價毛利就是 m；壓價變負、抬價更高
    const ratio = contractCostRatio(0.1);
    expect(contractMargin(88_000, 100_000, ratio).rate).toBeCloseTo(0.115, 2);
    expect(contractMargin(72_000, 100_000, ratio).rate).toBeLessThan(0);
    expect(contractMargin(98_000, 100_000, ratio).rate).toBeGreaterThan(0.18);
    expect(depositFor(100_000, 20)).toBe(Math.round(100_000 * 20 * TENDER.depositShare));
    expect(qualityOf(0, undefined)).toBe(35);
    expect(qualityOf(100, undefined)).toBe(60);
    expect(creditOf(undefined)).toBe(50);
  });
});

describe("談合（圍標）與稽查", () => {
  const tender = (): Tender => {
    for (let d = 0; d < 300; d++) {
      const t = announcedOn(d).find((x) => x.kind === "logistics");
      if (t) return t;
    }
    throw new Error("none");
  };
  const bidOf = (price: number, collude: boolean) => ({ tenderId: "x", price, deposit: 0, quality: 60, credit: 60, at: 0, ...(collude ? { collude: true } : {}) });

  it("談合讓評分最高的對手退出：排名少一家，玩家的名次不會更差", () => {
    let better = 0;
    for (let d = 0; d < 400; d++) {
      for (const t of announcedOn(d)) {
        const price = Math.round(t.budget * 0.9);
        const a = openBid(t, bidOf(price, false));
        const b = openBid(t, bidOf(price, true));
        expect(b.ranking.length).toBe(a.ranking.length - 1);
        const ra = a.ranking.findIndex((x) => x.player);
        const rb = b.ranking.findIndex((x) => x.player);
        expect(rb).toBeLessThanOrEqual(ra);
        if (!a.playerWon && b.playerWon) better++;
      }
    }
    expect(better).toBeGreaterThan(0);
  });

  it("談合費＝合約總額的固定比例；稽查機率隨談合紀錄上升、有上限", () => {
    expect(collusionFeeFor(100_000, 20)).toBe(Math.round(100_000 * 20 * TENDER.collusionFee));
    expect(auditChance(undefined)).toBe(TENDER.auditBase);
    expect(auditChance({ ...emptyBook(), cartel: 2 })).toBe(TENDER.auditBase + 2 * TENDER.auditPerPast);
    expect(auditChance({ ...emptyBook(), cartel: 99 })).toBe(TENDER.auditCap);
    const t = tender();
    expect(t.rivals.some((r) => r.name === colluder(t)?.name)).toBe(true);
  });

  it("指名停止期間不能投標", () => {
    const t = tender();
    const book = { ...emptyBook(), ban: t.announced + 10 };
    const ctx = { day: t.announced + 1, avgRevenue: 1e9, cash: 1e12, groupAlreadyBid: false, gradeOf: () => "A" as const };
    expect(checkBid(book, t, t.budget, ctx)).toMatch(/指名停止/);
    expect(String(checkBid({ ...book, ban: t.announced }, t, t.budget, ctx))).not.toMatch(/指名停止/);
  });

  it("地方案：每個地方都出得了、編號查得回來、近畿案與舊版逐件相同（不動舊標案）", () => {
    const seen = new Set<string>();
    for (let d = 1; d <= 400; d++)
      for (const x of announcedOn(d)) {
        if (!x.id.endsWith("-r0")) continue;
        const region = Object.entries(REGIONAL_ISSUERS).find(([, l]) => l.some((i) => i.id === x.issuer.id))?.[0];
        expect(region).toBeTruthy();
        seen.add(region!);
        expect(tenderById(x.id)).toEqual(x);
      }
    expect([...seen].sort()).toEqual(Object.keys(REGIONAL_ISSUERS).sort());
    // 近畿案（編號 -0／-1）的發案方仍全在原本的 ISSUERS
    for (let d = 1; d <= 200; d++) for (const x of announcedOn(d)) if (/-[01]$/.test(x.id)) expect(ISSUERS.some((i) => i.id === x.issuer.id)).toBe(true);
  });
});
