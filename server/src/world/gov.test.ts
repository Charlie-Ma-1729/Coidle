import { describe, expect, it } from "vitest";
import { AUCTION, CASE_BY_ID, COMMISSIONS, GOV_CASES, LICENSE_BY_ID, quarterCases, activeLicenses, bidTiers, fiscalBand, fiscalIndex, govTraffic, openBids, quarterPolicies, tierSlots } from "@coidle/shared";
import { openDb } from "../db/db";
import { Repo } from "../db/repo";
import { MallService } from "../services/mallService";
import { dailyGroups } from "./gov";

describe("特許競拍規則", () => {
  it("依納稅分三組，沒繳稅的是新銳", () => {
    const t = bidTiers(new Map([["a", 500], ["b", 400], ["c", 300], ["d", 0], ["e", 0]]));
    expect([t.get("a"), t.get("b"), t.get("c"), t.get("d")]).toEqual(["large", "medium", "medium", "new"]);
  });
  it("名額不足 3 個時三組輪流", () => {
    expect(tierSlots(LICENSE_BY_ID.tobacco!, 1, 0)).toEqual({ large: 1, medium: 0, new: 0 });
    expect(tierSlots(LICENSE_BY_ID.tobacco!, 1, 2)).toEqual({ large: 0, medium: 0, new: 1 });
  });
  it("得標者都付最低得標價，低於底價的不算", () => {
    const r = openBids([{ bidder: "a", amount: 900 }, { bidder: "b", amount: 700 }, { bidder: "c", amount: 800 }, { bidder: "d", amount: 10 }], 2, 100, 1);
    expect(r).toEqual({ winners: ["a", "c"], price: 800 });
  });
});

describe("特許競拍流程", () => {
  const DAY_MS = 4 * 3_600_000;
  it("出價圈存、開標得標、店裡賣得出去", () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u", "u", "x", now);
    const { mallId } = service.adminCreateTestMall(user, "測試");
    // 走到「這座商場的組別有名額」的某一季第 1 天
    let good;
    for (let i = 0; i < 400 && !good; i++) {
      const v = service.gov.view(mallId, user);
      good = v.bidding && v.day === 1 ? v.goods.find((g) => g.slots > 0) : undefined;
      if (!good) now += DAY_MS;
    }
    expect(good).toBeTruthy();
    good = good!;
    const before = service.sync(mallId).funds;
    service.gov.bid(mallId, user, good.id, good.reserve * 3);
    expect(service.sync(mallId).funds).toBeLessThan(before);
    now += AUCTION.openDay * DAY_MS;
    service.tickAll();
    const s = service.sync(mallId);
    const held = s.licenses!.find((h) => h.good === good.id)!;
    expect(held.shopId).toBeTruthy();
    expect(activeLicenses(s.licenses, held.shopId!, held.from).length).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) {
      now += DAY_MS;
      service.tickAll();
    }
    expect(service.sync(mallId).licenses!.find((h) => h.good === good.id)!.earned).toBeGreaterThan(0);
  }, 60_000);
});

describe("季政策", () => {
  it("指數依過去四季平均，沒有歷史當持平", () => {
    expect(fiscalIndex(50, [0, 0, 0, 0])).toBe(100);
    expect(fiscalBand(fiscalIndex(130, [100, 100, 100, 100]))).toBe("surplus");
    expect(fiscalBand(fiscalIndex(60, [100, 100]))).toBe("deficit");
  });
  it("抽 1–3 項、不重複；效果只在期間內", () => {
    for (let q = 0; q < 40; q++) {
      const ids = quarterPolicies("surplus", q);
      expect(ids.length).toBeGreaterThanOrEqual(1);
      expect(new Set(ids).size).toBe(ids.length);
    }
    const fx = [{ id: "handout" as const, from: 10, until: 39, traffic: 1.12 }];
    expect([govTraffic(fx, 9), govTraffic(fx, 10), govTraffic(fx, 40)]).toEqual([1, 1.12, 1]);
  });
});

describe("政府案件", () => {
  it("案件代碼不重複；需要事業的案子沒人經營就不抽；活動只抽當季", () => {
    expect(new Set([...GOV_CASES, ...COMMISSIONS].map((c) => c.id)).size).toBe(GOV_CASES.length + COMMISSIONS.length);
    for (let q = 0; q < 12; q++) {
      for (const id of quarterCases(q, 8, new Set())) {
        expect(CASE_BY_ID[id]!.needs).toBeUndefined();
        const months = CASE_BY_ID[id]!.months;
        if (months) expect(months).toContain(8);
      }
    }
  });
  it("承接委託後按日入帳", () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u2", "u2", "x", now);
    const { mallId } = service.adminCreateTestMall(user, "測試");
    service.gov.take(mallId, "cm0");
    expect(() => service.gov.take(mallId, "cm0")).toThrow();
    for (let i = 0; i < 4; i++) {
      now += 4 * 3_600_000;
      service.tickAll();
    }
    expect(service.sync(mallId).govCases![0]!.earned).toBeGreaterThan(0);
  }, 60_000);
});

describe("出價身分與估價", () => {
  const DAY_MS = 4 * 3_600_000;
  const setup = () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u3", "u3", "x", now);
    const { mallId } = service.adminCreateTestMall(user, "身分測試");
    return { repo, service, user, mallId, advance: () => (now += DAY_MS) };
  };

  it("畫面資料帶出目前是哪座商場", () => {
    const { service, user, mallId } = setup();
    expect(service.gov.view(mallId, user).actor).toEqual({ kind: "mall", name: expect.stringContaining("身分測試"), group: null });
  });

  it("舊算法存的本季底價：沒人出價的項目重算，有人出價的不動；分組與案件不變", () => {
    const { repo, service, user, mallId } = setup();
    service.gov.view(mallId, user);
    const quarter = repo.db.prepare("SELECT quarter FROM gov_quarters").get() as { quarter: number };
    const data = JSON.parse(repo.govQuarter(quarter.quarter)!);
    const cases = data.cases as string[];
    delete data.v;
    for (const id of Object.keys(data.reserves)) data.reserves[id] = { large: 7, medium: 7, new: 7 };
    repo.saveGovQuarter(quarter.quarter, JSON.stringify(data));
    repo.saveGovBid(quarter.quarter, "toto", "m999", 999, user, "new", 7);
    service.gov.view(mallId, user);
    const next = JSON.parse(repo.govQuarter(quarter.quarter)!);
    expect(next.cases).toEqual(cases);
    expect(next.reserves.tobacco.new).not.toBe(7);
    expect(next.reserves.toto.new).toBe(7);
  });

  it("每店每日組數從日報推算，沒紀錄用預設值", () => {
    const report = { units: 600, groups: 300, shops: [{ id: "a", units: 200 }, { id: "b", units: 80 }] };
    const s = { shops: [{ id: "a", category: "bar", mode: "direct" }, { id: "b", category: "bar", mode: "direct" }], reports: [report, report] } as never;
    expect(dailyGroups(s, "bar")).toBe(100);
    expect(dailyGroups(s, "sushi")).toBe(AUCTION.defaultDailyGroups);
  });
});
