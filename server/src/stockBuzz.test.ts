import { describe, expect, it } from "vitest";
import { PriceEngineV2 } from "../../shared/src/game/market/engine";
import { DEFAULT_SERVER_CLOCK, STOCK_GROUPS, tradingDayIndex, tradingDayOnOrAfter } from "@coidle/shared";
import { PLAYER_CAP, readOpinion, type StockBoard } from "./world/stockBuzz";
import { CommunityService, type CommunityHost } from "./world/community";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";

describe("町聲話題對股價的影響", () => {
  const key = STOCK_GROUPS[0]!.key;
  const startRealMs = Date.UTC(2026, 11, 29);

  it("只從跳動的那一步開始改價，之前的價格一樣", () => {
    const make = (buzz?: (k: string, d: number) => { step: number; pct: number }[]) => new PriceEngineV2(7, DEFAULT_SERVER_CLOCK, { startRealMs, ...(buzz ? { buzz } : {}) });
    const plain = make();
    const day = tradingDayOnOrAfter(plain.startDay + 1);
    const i = tradingDayIndex(day) - tradingDayIndex(tradingDayOnOrAfter(plain.startDay));
    const hot = make((k, d) => (k === key && d === day ? [{ step: 40, pct: 4 }] : []));
    const a = plain.intradayPrices(key, i)!;
    const b = hot.intradayPrices(key, i)!;
    expect([...b.slice(0, 40)]).toEqual([...a.slice(0, 40)]);
    expect(b[40]! / a[40]!).toBeGreaterThan(1.02);
  });

  it("看得出是在講哪家、好話還是壞話；沒講公司或沒有好惡就不算", () => {
    const g = STOCK_GROUPS[0]!;
    expect(readOpinion(`${g.name} 真的不錯`)).toMatchObject({ good: true });
    expect(readOpinion(`${g.name} 服務不好`)).toMatchObject({ good: false });
    expect(readOpinion(`今天經過 ${g.name}`)).toBeNull();
    expect(readOpinion("這家店很棒")).toBeNull();
    // 平均影響低於來回手續費 1%
    expect(PLAYER_CAP).toBeLessThanOrEqual(1.5);
  });

  it("玩家貼文會推股價：同一人同一家一天一次，公司合計不超過上限", () => {
    const g = STOCK_GROUPS[0]!;
    const repo = new Repo(openDb(":memory:"));
    const added: number[] = [];
    const stocks: StockBoard = {
      nextSlot: () => ({ day: 100, step: 10, at: 0 }),
      add: (company, _slot, pct) => {
        expect(company).toBe(g.key);
        added.push(pct);
      },
      playerTotal: () => added.reduce((a, p) => a + Math.abs(p), 0),
    };
    const now = Date.UTC(2026, 11, 29);
    const community = new CommunityService(repo, () => now, { stocks } as unknown as CommunityHost, () => 0.99);
    const post = (user: number) => community.db.add({ ts: now, author_key: `u:${user}`, author_name: "p", handle: `p${user}`, author_kind: "person", kind: "talk", user_id: user, text: `${g.name} 不推`, reviewed: 1 });
    post(1);
    post(1);
    post(2);
    post(3);
    (community as unknown as { stockOpinions(): void }).stockOpinions();
    (community as unknown as { stockOpinions(): void }).stockOpinions();
    expect(added.length).toBe(2);
    expect(added.every((p) => p < 0)).toBe(true);
    expect(stocks.playerTotal(g.key, 100)).toBeCloseTo(PLAYER_CAP);
  });
});
