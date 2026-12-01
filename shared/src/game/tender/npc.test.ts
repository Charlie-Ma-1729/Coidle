import { describe, expect, it } from "vitest";
import { KIND_SECTORS, SPECIALIST, TENDER, TENDER_KINDS, announcedOn, isHome, isSpecialist, sectorOfGroup, PORTFOLIO, rivalPool } from "./index";
import { entitiesOfKind } from "../world/entities";
import { NPC_BUZZ, industryBoard, industryFeed, npcBuzzOf, npcGroupBuzz, npcResultOf } from "./npc";

const D0 = 20_000;

describe("NPC 集團專長（D1）", () => {
  it("每個標案事業都有本行主業，且主業真的存在於登記簿的 40 家集團", () => {
    for (const k of TENDER_KINDS) {
      expect(KIND_SECTORS[k]?.length, k).toBeGreaterThan(0);
      expect(KIND_SECTORS[k]!.some((sec) => sectorOfGroup("北嶺鉄道グループ") === sec || sectorOfGroup("紅葉ホテルズ") === sec || sectorOfGroup("瑞穂エナジー") === sec || sectorOfGroup("輝広告社") === sec || sectorOfGroup("疾風ロジスティクス") === sec), k).toBe(true);
    }
    expect(isSpecialist("飯店", "hotel")).toBe(true);
    expect(isSpecialist("飯店", "energy")).toBe(false);
  });
  it("旗下事業組合：主業之外也算本行；登記簿裡找不到的 id 不能亂寫", () => {
    expect(isHome("北嶺鉄道グループ", "ads")).toBe(true);
    expect(isHome("北嶺鉄道グループ", "energy")).toBe(false);
    expect(isHome("不存在的集團", "ads")).toBe(false);
    const ids = new Set(rivalPool().length ? Object.keys(PORTFOLIO) : []);
    expect(ids.size).toBe(Object.keys(PORTFOLIO).length);
    for (const id of Object.keys(PORTFOLIO)) expect(isHome(entitiesOfKind("group").find((e) => e.id === id)?.name ?? "", PORTFOLIO[id]![0]!), id).toBe(true);
  });
  it("對手名單仍是 2–4 家、不重複；本行集團出場比例明顯高於隨機（約六成）", () => {
    let spec = 0;
    let all = 0;
    for (let d = D0; d < D0 + 400; d++) {
      for (const t of announcedOn(d)) {
        expect(t.rivals.length).toBeGreaterThanOrEqual(2);
        expect(t.rivals.length).toBeLessThanOrEqual(4);
        expect(new Set(t.rivals.map((r) => r.name)).size).toBe(t.rivals.length);
        for (const r of t.rivals) {
          all++;
          if (isHome(r.name, t.kind)) spec++;
          expect(r.quality).toBeLessThanOrEqual(100);
        }
      }
    }
    expect(all).toBeGreaterThan(300);
    expect(spec / all).toBeGreaterThan(SPECIALIST.pickPct / 100 - 0.12);
  });
  it("本行對手的品質平均比非本行高（加成 +6）", () => {
    const q = { h: [] as number[], o: [] as number[] };
    for (let d = D0; d < D0 + 800; d++) for (const t of announcedOn(d)) for (const r of t.rivals) (isHome(r.name, t.kind) ? q.h : q.o).push(r.quality);
    const avg = (a: number[]): number => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    expect(avg(q.h)).toBeGreaterThan(avg(q.o) + 3);
  });
});

describe("業界動態與得標排行（D1）", () => {
  it("決定性：同一天同結果；得標者一定是該案的對手之一；價格在預算內", () => {
    expect(industryFeed(D0 + 100, 14)).toEqual(industryFeed(D0 + 100, 14));
    for (let d = D0; d < D0 + 120; d++) {
      for (const t of announcedOn(d)) {
        const r = npcResultOf(t)!;
        expect(t.rivals.map((x) => x.name)).toContain(r.winner);
        expect(r.price).toBeLessThanOrEqual(t.budget);
        expect(r.day).toBe(t.closes);
      }
    }
  });
  it("動態只含截止日落在窗口內的案子，新的在前；每天、每事業 0–2 件", () => {
    const day = D0 + 200;
    const feed = industryFeed(day, 14);
    expect(feed.length).toBeGreaterThan(5);
    for (const r of feed) {
      expect(r.day).toBeLessThanOrEqual(day);
      expect(r.day).toBeGreaterThanOrEqual(day - 13);
    }
    for (let i = 1; i < feed.length; i++) expect(feed[i - 1]!.day).toBeGreaterThanOrEqual(feed[i]!.day);
    // 與公告表一致：窗口內的件數＝公告日在 [day-13-window, day-window] 的案件數
    let n = 0;
    for (let d = day - 13 - TENDER.window; d <= day - TENDER.window; d++) n += announcedOn(d).length;
    expect(feed.length).toBe(n);
  });
  it("排行依件數、總額排序，件數合計＝動態件數；本行件數不超過得標件數", () => {
    const day = D0 + 300;
    const board = industryBoard(day, 60);
    expect(board.reduce((a, b) => a + b.wins, 0)).toBe(industryFeed(day, 60).length);
    for (let i = 1; i < board.length; i++) expect(board[i - 1]!.wins).toBeGreaterThanOrEqual(board[i]!.wins);
    for (const b of board) expect(b.home).toBeLessThanOrEqual(b.wins);
    // 本行集團得標占比明顯偏高
    const wins = board.reduce((a, b) => a + b.wins, 0);
    const home = board.reduce((a, b) => a + b.home, 0);
    expect(home / wins).toBeGreaterThan(0.4);
  });
});

describe("NPC 得標與旗下商場名聲（D1 後續）", () => {
  it("加成＝得標件數×係數、有上限、決定性", () => {
    expect(npcBuzzOf(0)).toBe(0);
    expect(npcBuzzOf(2)).toBeCloseTo(0.8);
    expect(npcBuzzOf(1000)).toBe(NPC_BUZZ.cap);
    const day = D0 + 300;
    const a = npcGroupBuzz(day);
    expect([...npcGroupBuzz(day)]).toEqual([...a]);
    for (const b of a.values()) {
      expect(b).toBeGreaterThan(0);
      expect(b).toBeLessThanOrEqual(NPC_BUZZ.cap);
    }
  });
  it("只有近期有得標的集團有加成，且與排行的件數對得起來", () => {
    const day = D0 + 300;
    const buzz = npcGroupBuzz(day);
    for (const r of industryBoard(day, NPC_BUZZ.days)) expect(buzz.get(r.name) ?? 0).toBe(npcBuzzOf(r.wins));
  });
});
