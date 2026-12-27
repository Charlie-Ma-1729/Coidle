// 藝人經紀第 5 步：外部邀約（決定性）與事務所評價連動集團 IPO（資金守恆）
import { afterEach, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, IPO, OFFER, STARTER_QUESTS, WORLD_EPOCH_MS, APPRAISAL_RATE, askOf, artistsOf, runsOf, dayOfTick, groupCashOf, mallBookValue, talentAppraisal, talentDay, talentOf, type GState, type MallState, type TalentDeep } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand, createInitialState, type Command } from "./sim";
import { calm } from "./testutil";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
function base(level = 9): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "talent" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 20_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).talent!;
const cmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "talent", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, cmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);
const cands = (s: MallState) => (v(s).deep!.talent as TalentDeep).cands!;
/** 簽 n 位歌手並把人氣拉到能接外部邀約 */
function agency(n = 3, area = "singer"): MallState {
  let s = act(base(), "setSpecialty", { area });
  s = act(s, "buildFacility", { id: "studio" });
  while (artistsOf(v(s)).length < n) {
    s = act(s, "audition", { tier: 2 });
    for (const c of cands(s)) if (artistsOf(v(s)).length < n) s = act(s, "sign", { id: c.id, offer: 1.4 });
  }
  for (const a of artistsOf(v(s))) {
    a.stage = "associate";
    a.pop = 60;
    a.skill = 60;
    a.stamina = 95;
  }
  return s;
}
const ctx = (s: MallState, i = 0) => ({ day: today(s) + i, shops: 1, level: 9, groups: 100 });

describe("外部邀約", () => {
  it("決定性：同 seed、同狀態、同日期，邀約完全一樣；邀約箱不超過上限；只出領域對得上的", () => {
    const run = () => {
      const s = agency();
      const out: string[] = [];
      for (let i = 0; i < 60; i++) {
        talentDay(v(s), ctx(s, i), s.seed);
        const t = talentOf(v(s));
        expect((t.offers ?? []).length).toBeLessThanOrEqual(OFFER.inbox);
        out.push(JSON.stringify(t.offers ?? []));
      }
      return out.join("|");
    };
    const a = run();
    expect(a).toBe(run());
    expect(a.length).toBeGreaterThan(5);
  });
  it("接下邀約：案子帶報酬倍率 x，每日收入隨 x 放大；外部案子不能從案子目錄排", () => {
    const s = agency();
    const t = talentOf(v(s));
    t.offers = [{ id: 1, job: "xtv", client: "シティ放送", x: 1.4, until: today(s) + 5 }];
    const a = artistsOf(v(s))[0]!;
    expect(fails(s, cmd("book", { id: a.id, job: "xtv" }))).toMatch(/邀約箱/);
    const s2 = act(s, "acceptOffer", { id: 1, artist: a.id });
    expect(runsOf(artistsOf(v(s2))[0]!)).toMatchObject([{ id: "xtv", x: 1.4 }]);
    expect(talentOf(v(s2)).offers).toHaveLength(0);
    // 同一個人同一個案子 x=1 的對照
    const s3 = agency();
    talentOf(v(s3)).offers = [{ id: 1, job: "xtv", client: "シティ放送", x: 1, until: today(s3) + 5 }];
    const s4 = act(s3, "acceptOffer", { id: 1, artist: artistsOf(v(s3))[0]!.id });
    const r1 = talentDay(v(s2), ctx(s2), s2.seed).revenue;
    const r0 = talentDay(v(s4), ctx(s4), s4.seed).revenue;
    // 其他兩位藝人只有待命小通告、兩邊一樣：差額只來自這件邀約
    const base1 = artistsOf(v(s2)).filter((x) => x.id !== a.id).reduce((n, x) => n + (x.earned ?? 0), 0);
    expect(r1).toBeGreaterThan(r0);
    expect(base1).toBeGreaterThanOrEqual(0);
  });
  it("條件不符不能接；領域限定的邀約（音樂祭只給歌手／樂團／偶像）", () => {
    const s = agency(3, "host");
    talentOf(v(s)).offers = [{ id: 1, job: "xfest", client: "湾岸ロックフェス", x: 1.2, until: today(s) + 5 }];
    const a = artistsOf(v(s))[0]!;
    expect(fails(s, cmd("acceptOffer", { id: 1, artist: a.id }))).toMatch(/領域/);
    expect(fails(s, cmd("acceptOffer", { id: 99, artist: a.id }))).toMatch(/不在了/);
  });
  it("過期的邀約被收掉；可以婉拒；自動排檔會派人接", () => {
    const s = agency();
    const t = talentOf(v(s));
    t.offers = [{ id: 1, job: "xcm", client: "あおぞら飲料", x: 1.2, until: today(s) - 1 }];
    const r = talentDay(v(s), ctx(s), s.seed);
    expect((talentOf(v(s)).offers ?? []).every((o) => o.id !== 1)).toBe(true);
    expect(r.logs.join("")).toContain("期限過了");
    const s2 = agency();
    talentOf(v(s2)).offers = [{ id: 7, job: "xcm", client: "あおぞら飲料", x: 1.2, until: today(s2) + 4 }];
    const s3 = act(s2, "declineOffer", { id: 7 });
    expect(talentOf(v(s3)).offers).toHaveLength(0);
    const s4 = agency();
    talentOf(v(s4)).auto = true;
    talentOf(v(s4)).offers = [{ id: 7, job: "xcm", client: "あおぞら飲料", x: 1.2, until: today(s4) + 4 }];
    talentDay(v(s4), ctx(s4), s4.seed);
    expect(artistsOf(v(s4)).some((a) => runsOf(a).some((r) => r.id === "xcm" && r.x === 1.2))).toBe(true);
  });
});

describe("事務所評價與集團估值", () => {
  it("評價 = 簽約金估價 × 比例；估價低於簽約花費；算進股權估值、不算進現金與淨資產", () => {
    const s = agency(3);
    const arts = artistsOf(v(s));
    const expected = Math.round(arts.reduce((n, a) => n + askOf(a.pop, a.pot) * APPRAISAL_RATE, 0));
    expect(talentAppraisal(s)).toBe(expected);
    const stripped = structuredClone(s);
    (stripped.ventures as Record<string, GState>).talent!.deep = { talent: { artists: [] } };
    expect(mallBookValue(s) - mallBookValue(stripped)).toBeGreaterThanOrEqual(expected - 1);
    expect(groupCashOf(s)).toBe(groupCashOf(stripped) + (v(s).cash ?? 0) - (v(stripped).cash ?? 0));
    // 剛簽下、人氣沒變的新人：評價 < 實付簽約金（出價 ≥ 0.8 倍的簽約金估價 > 0.5 倍）
    const fresh = act(act(base(), "setSpecialty", { area: "singer" }), "audition", { tier: 2 });
    const c = cands(fresh)[0]!;
    const paid = Math.round(c.ask * 1.0);
    const signed = act(fresh, "sign", { id: c.id, offer: 1.4 });
    expect(talentAppraisal(signed)).toBeLessThan(paid);
  });
});

// ───────── 集團 IPO 資金守恆（有事務所的集團）─────────
const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { id: me.user.id as number, cookie };
}

describe("集團 IPO：有藝人事務所的集團，資金守恆、發行價含事務所評價", () => {
  it("開一檔 → 認購 → 配售：錢包＋商場現金＋集團與事業現金＋預扣＋手續費守恆；估值比沒有藝人時高", async () => {
    clock.t = WORLD_EPOCH_MS + 60 * DAY;
    const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
    opened.push(a);
    const issuer = await reg(a, "alice");
    const inv = [await reg(a, "bob"), await reg(a, "carol")];
    const target = a.service.createMall(issuer.id, "發行商場").mallId;
    const others = inv.map((u, i) => a.service.createMall(u.id, `投資人商場${i}`).mallId);
    calm(a.service, target, ...others);
    a.repo.vouchAllMembers();
    // 發行商場：等級、營業額、近 7 日都賺錢；開集團與藝人事務所、簽幾位藝人
    let s = structuredClone(a.service.sync(target));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 9;
    s.totalRevenue = 5_000_000_000;
    s.funds = 60_000_000_000;
    const day = Math.floor(s.tick / 288);
    s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 10_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 1_000_000, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
    s.flags["feature:instant_build"] = true; // 這裡不驗工期
    s = apply(s, { type: "foundGroup", name: "星見集團" });
    s.group!.foundedTick -= (IPO.minGroupDays + 10) * 288;
    s = apply(s, { type: "foundVenture", kind: "talent" });
    s = apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 5_000_000_000 });
    s = act(s, "setSpecialty", { area: "singer" });
    while (artistsOf(v(s)).length < 3) {
      s = act(s, "audition", { tier: 3 });
      for (const c of cands(s)) if (artistsOf(v(s)).length < 3) s = act(s, "sign", { id: c.id, offer: 1.4 });
    }
    expect(talentAppraisal(s)).toBeGreaterThan(0);
    cacheOf(a).set(target, s);
    for (const u of inv) a.repo.addCash(u.id, 50_000_000_000);
    const mallIds = [target, ...others];
    const total = () => {
      let sum = a.repo.ipoReservedTotal();
      for (const u of [issuer, ...inv]) sum += a.repo.walletOf(u.id);
      for (const m of mallIds) {
        const st = a.service.sync(m);
        sum += st.funds + groupCashOf(st);
      }
      return sum;
    };
    const before = total();
    const offer = a.service.ipo.open(target, issuer.id, 300);
    expect(offer.price).toBeGreaterThan(0);
    inv.forEach((u) => a.service.ipo.order(u.id, offer.id, 120));
    expect(total()).toBe(before);
    a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
    const done = a.repo.ipoOfferById(offer.id)!;
    expect(done.status).toBe("done");
    expect(a.repo.ipoReservedTotal()).toBe(0);
    expect(total() + done.fees).toBe(before);
    expect(IPO.maxOfferPct).toBeGreaterThan(0);
    // 估值：有藝人 > 沒藝人
    const st = a.service.sync(target);
    const noArts = structuredClone(st);
    (noArts.ventures as Record<string, GState>).talent!.deep = { talent: { artists: [] } };
    expect(mallBookValue(st)).toBeGreaterThan(mallBookValue(noArts));
  });
});
