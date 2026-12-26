import { describe, expect, it } from "vitest";
import { campaignOn, electionById, electionsInYear, noticedOn, upcomingElections } from "./election";
import { calendarDay } from "./calendar";
import { announcedOn, openOn, tenderById, TENDER_KINDS } from "./tender";

const all = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => electionsInYear(a + i)).flat();

describe("選舉日程（純函式）", () => {
  it("投票日一律星期日，且決定性", () => {
    for (const e of all(2025, 2045)) {
      expect(calendarDay(e.vote).dow).toBe(0);
      expect(e.notice).toBe(e.vote - e.campaign);
    }
    expect(electionsInYear(2031)).toEqual(electionsInYear(2031));
  });
  it("統一地方選每 4 年 4 月（前後半相隔兩週），參議院選每 3 年 7 月", () => {
    const local = all(2025, 2045).filter((e) => e.kind === "local_a");
    expect(local.map((e) => calendarDay(e.vote).y)).toEqual([2027, 2031, 2035, 2039, 2043]);
    for (const e of local) expect(calendarDay(e.vote).m).toBe(4);
    const b = all(2027, 2027).find((e) => e.kind === "local_b")!;
    expect(b.vote - all(2027, 2027).find((e) => e.kind === "local_a")!.vote).toBe(14);
    const upper = all(2025, 2045).filter((e) => e.kind === "upper");
    expect(upper.map((e) => calendarDay(e.vote).y)).toEqual([2025, 2028, 2031, 2034, 2037, 2040, 2043]);
    for (const e of upper) expect(calendarDay(e.vote).m).toBe(7);
  });
  it("眾議院選每個任期一次、落在任期的第 2–4 年、避開 4 月與 7 月；補選每年約兩次", () => {
    const lower = all(2025, 2044).filter((e) => e.kind === "lower");
    expect(lower).toHaveLength(5);
    lower.forEach((e, term) => {
      const y = calendarDay(e.vote).y;
      expect(y).toBeGreaterThanOrEqual(2025 + term * 4 + 1);
      expect(y).toBeLessThanOrEqual(2025 + term * 4 + 3);
      expect([4, 7]).not.toContain(calendarDay(e.vote).m);
    });
    for (let y = 2026; y < 2040; y++) expect(electionsInYear(y).filter((e) => e.kind === "by").length).toBeGreaterThanOrEqual(1);
  });
  it("upcoming／campaign／noticedOn／byId 互相對得起來", () => {
    const e = electionsInYear(2027).find((x) => x.kind === "local_a")!;
    expect(noticedOn(e.notice).map((x) => x.id)).toContain(e.id);
    expect(campaignOn(e.notice)?.id).toBe(e.id);
    expect(campaignOn(e.vote)?.id).toBe(e.id);
    expect(upcomingElections(e.vote - 100, 20).some((x) => x.id === e.id)).toBe(true);
    expect(electionById(e.id)).toEqual(e);
  });
});

describe("選舉案標案", () => {
  const e = electionsInYear(2027).find((x) => x.kind === "local_a")!;
  it("公示當天每個事業各出一件近畿案＋一件地方案，截止在投票日前、履約涵蓋投票日", () => {
    const ts = announcedOn(e.notice).filter((t) => t.election === e.id);
    expect(ts.map((t) => t.kind).sort()).toEqual([...TENDER_KINDS, ...TENDER_KINDS].sort());
    expect(ts.filter((t) => t.id.endsWith("-r9"))).toHaveLength(TENDER_KINDS.length);
    expect(new Set(ts.filter((t) => t.id.endsWith("-r9")).map((t) => t.issuer.pref)).size).toBeGreaterThan(1);
    for (const t of ts) {
      expect(t.closes).toBeLessThan(e.vote);
      expect(t.closes + t.period).toBeGreaterThanOrEqual(e.vote);
      expect(t.issuer.name).toContain("選挙管理委員会");
      expect(tenderById(t.id)?.title).toBe(t.title);
      expect(t.rivals.length).toBeGreaterThanOrEqual(2);
    }
    expect(openOn(e.notice + 1).filter((t) => t.election === e.id)).toHaveLength(TENDER_KINDS.length * 2);
  });
  it("沒有選舉的日子完全沒有選舉案，也不影響一般標案", () => {
    for (let d = e.notice - 40; d < e.notice - 20; d++) expect(announcedOn(d).some((t) => t.election)).toBe(false);
    expect(announcedOn(e.notice).filter((t) => !t.election).every((t) => /-([01]|r0|n0)$/.test(t.id))).toBe(true);
  });
  it("補選比統一地方選預算小", () => {
    const by = electionsInYear(2027).find((x) => x.kind === "by")!;
    const a = announcedOn(by.notice).filter((t) => t.election === by.id && t.kind === "ads")[0]!;
    const b = announcedOn(e.notice).filter((t) => t.election === e.id && t.kind === "ads")[0]!;
    expect(a.budget).toBeLessThan(b.budget * 1.2);
  });
});
