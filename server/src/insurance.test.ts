import { afterEach, describe, expect, it } from "vitest";
import { BIZ_INSURANCE, FIN, GROUP_MIN_REVENUE, INS, STARTER_QUESTS, TICKS_PER_DAY, WORLD_EPOCH_MS, exposureOf, insView, repayPlan, splitClaim, underwriteBlock, weekRoom, newIns, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim";
import { financeDaily, noteClosure } from "./sim/finance";
import { insuranceDay } from "./sim/deep/financeIns";
import { financeVentureOf } from "./world/insurance";
import { calm } from "./testutil";

// 金融業 8.1b：玩家保險。保費、理賠、系統再保險墊付都要守恆（總資金只因「系統墊付」增加、「還款」減少）；安全閥全部有測試。
const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 40 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { cookie, id: me.user.id as number };
}
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
const put = (a: App, id: number, s: MallState) => cacheOf(a).set(id, s);
const get = (a: App, id: number): MallState => a.service.sync(id);

/** m1＝保險公司（有金融業、開放承保）、m2＝被保商場、m3＝另一個被保商場；全部 Lv8、分配制集團 */
async function world(opts: { insurerCash?: number; maxExposure?: number } = {}) {
  clock.t = WORLD_EPOCH_MS + 40 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const u1 = await reg(a, "alice");
  const u2 = await reg(a, "bob");
  const u3 = await reg(a, "carol");
  const m1 = a.service.createMall(u1.id, "保險商場").mallId;
  const m2 = a.service.createMall(u2.id, "被保商場").mallId;
  const m3 = a.service.createMall(u3.id, "另一座商場").mallId;
  calm(a.service, m1, m2, m3);
  for (const [id, name] of [[m1, "保險集團"], [m2, "乙集團"], [m3, "丙集團"]] as const) {
    let s = structuredClone(get(a, id));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 8;
    s.funds = 1_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    const r = applyCommand(s, { type: "foundGroup", name });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    s.group!.treasury = 100_000_000_000;
    put(a, id, s);
  }
  // m1 開金融業、撥現金、開放承保
  let s1 = structuredClone(get(a, m1));
  const f = applyCommand(s1, { type: "foundVenture", kind: "finance" });
  if (!f.ok) throw new Error(f.error);
  s1 = f.state;
  const t = applyCommand(s1, { type: "groupTransfer", from: "treasury", to: "finance", amount: opts.insurerCash ?? 5_000_000_000 });
  if (!t.ok) throw new Error(t.error);
  s1 = t.state;
  const o = applyCommand(s1, { type: "ventureAct", kind: "finance", action: "setIns", args: { open: true, maxExposure: opts.maxExposure ?? 100_000_000 } });
  if (!o.ok) throw new Error(o.error);
  put(a, m1, o.state);
  a.service.insurance.register(m1);
  return { a, u1, u2, u3, m1, m2, m3 };
}
const fin = (a: App, m: number): GState => financeVentureOf(get(a, m))!.v;
const cash = (a: App, m: number): number => fin(a, m).cash!;
/** 世界總資金（用商場現金＋集團庫＋金融業事業現金；本測試只在這三座商場內移動） */
const total = (a: App, ms: number[]): number => ms.reduce((n, m) => n + get(a, m).funds + (get(a, m).group?.treasury ?? 0) + (financeVentureOf(get(a, m))?.v.cash ?? 0), 0);

/** 讓被保商場跑一次每日結算（保費）並把一間店標成「今天意外停業」 */
function closeAndSettle(a: App, m: number, ticks = TICKS_PER_DAY): number {
  const s = structuredClone(get(a, m));
  const shop = s.shops.find((x) => x.mode === "direct")!;
  shop.day.revenue = 2_000_000;
  s.reports = [];
  noteClosure(s, shop, ticks);
  const before = s.funds;
  financeDaily(s);
  put(a, m, s);
  return s.funds - before;
}

describe("純規則", () => {
  it("承保額度：玩家上限與準備金取小；重整中、關閉、額度滿都不接新單", () => {
    const ins = newIns();
    expect(underwriteBlock(ins, 300_000_000, 0, 1)).toMatch(/不接新單/);
    ins.open = true;
    ins.maxExposure = BIZ_INSURANCE[1]!.cap * 2;
    expect(underwriteBlock(ins, 300_000_000, 0, 1)).toBeNull();
    expect(underwriteBlock(ins, 300_000_000, 0, 2)).toMatch(/額度/); // 方案 2 的單次上限 2.4M > 玩家上限 1.2M
    ins.policies["7"] = { level: 1, since: 0, premiums: 0, claims: 0 };
    ins.policies["8"] = { level: 1, since: 0, premiums: 0, claims: 0 };
    expect(exposureOf(ins)).toBe(BIZ_INSURANCE[1]!.cap * 2);
    expect(underwriteBlock(ins, 300_000_000, 0, 1)).toMatch(/額度/);
    expect(underwriteBlock(ins, 300_000_000, 0, 1, "7")).toBeNull(); // 同一人換方案先扣掉舊額度
    ins.maxExposure = 1e12;
    expect(underwriteBlock(ins, 1_000_000, 900_000, 1)).toMatch(/額度/); // 準備金扣掉點數負債後只剩 10 萬
    ins.advance = 1;
    expect(underwriteBlock(ins, 300_000_000, 0, 1)).toMatch(/重整/);
  });
  it("理賠拆分與還款計畫：先付現金、不足由系統墊；還款先扣現金再扣準備金", () => {
    expect(splitClaim(500, 300)).toEqual({ fromCash: 300, advanced: 0 });
    expect(splitClaim(100, 300)).toEqual({ fromCash: 100, advanced: 200 });
    expect(splitClaim(-5, 300)).toEqual({ fromCash: 0, advanced: 300 });
    const r = repayPlan(1_000_000, 100_000, 10_000_000);
    expect(r.fromCash).toBe(25_000);
    expect(r.fromReserve).toBe(500_000);
    expect(repayPlan(10, 1_000_000, 1_000_000)).toEqual({ fromCash: 10, fromReserve: 0 });
    expect(repayPlan(0, 1, 1)).toEqual({ fromCash: 0, fromReserve: 0 });
  });
  it("被保人 7 天理賠窗口：用掉的算進去，過期的不算", () => {
    const cap = BIZ_INSURANCE[2]!.cap * INS.weekCapMult;
    expect(weekRoom(2, [], 1000)).toBe(cap);
    expect(weekRoom(2, [{ tick: 900, amount: 1_000_000 }], 1000)).toBe(cap - 1_000_000);
    expect(weekRoom(2, [{ tick: 900, amount: 1_000_000 }], 900 + INS.weekTicks)).toBe(cap);
  });
});

describe("投保／退保", () => {
  it("不接新單、關係企業、方案無效、額度不夠都被擋；成功後兩邊記錄一致", async () => {
    const w = await world({ maxExposure: BIZ_INSURANCE[1]!.cap });
    expect(() => w.a.service.insurance.choose(w.m2, 3, w.m1)).toThrow(/1 或 2/);
    expect(() => w.a.service.insurance.choose(w.m2, 2, w.m1)).toThrow(/額度/); // 上限只夠一張基本保單
    expect(() => w.a.service.insurance.choose(w.m1, 1, w.m1)).toThrow(/另一座/);
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    expect(get(w.a, w.m2).finance).toMatchObject({ insurance: 1, insurerMall: w.m1 });
    expect(insView(fin(w.a, w.m1)).policies[String(w.m2)]).toMatchObject({ level: 1 });
    expect(() => w.a.service.insurance.choose(w.m3, 1, w.m1)).toThrow(/額度/); // 滿了
    // 名錄
    expect(w.a.service.insurance.insurers(w.m3).find((x) => x.mallId === w.m1)?.block[1]).toMatch(/額度/);
    expect(w.a.service.insurance.policiesOf(w.m1)).toHaveLength(1);
  });
  it("改回霞生命保険：保單取消、額度釋出；被保人自己改方案也會讓保單失效", async () => {
    const w = await world();
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    w.a.service.insurance.leave(w.m2);
    expect(get(w.a, w.m2).finance?.insurerMall).toBeUndefined();
    expect(Object.keys(insView(fin(w.a, w.m1)).policies)).toHaveLength(0);
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    const s = structuredClone(get(w.a, w.m2));
    const r = applyCommand(s, { type: "setBizInsurance", level: 2 });
    expect(r.ok).toBe(true);
    put(w.a, w.m2, (r as { state: MallState }).state);
    w.a.service.insurance.tick();
    expect(Object.keys(insView(fin(w.a, w.m1)).policies)).toHaveLength(0);
  });
});

describe("保費與理賠（守恆）", () => {
  it("保費：被保商場現金減少多少，保險公司事業現金就增加多少；總資金不變", async () => {
    const w = await world();
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    const ms = [w.m1, w.m2];
    const t0 = total(w.a, ms);
    const c0 = cash(w.a, w.m1);
    const s = structuredClone(get(w.a, w.m2));
    const f0 = s.funds;
    financeDaily(s);
    put(w.a, w.m2, s);
    const paid = f0 - s.funds;
    expect(paid).toBeGreaterThan(0);
    w.a.service.insurance.flushOne(w.m2);
    expect(cash(w.a, w.m1) - c0).toBe(paid);
    expect(total(w.a, ms)).toBe(t0);
    expect(insView(fin(w.a, w.m1)).premiums).toBe(paid);
    expect(get(w.a, w.m2).finance?.insOut ?? []).toHaveLength(0); // outbox 已清空，不會重複入帳
    w.a.service.insurance.flushOne(w.m2);
    expect(cash(w.a, w.m1) - c0).toBe(paid);
  });

  it("理賠（保險公司賠得起）：被保人領到的 ＝ 保險公司付出的；總資金不變", async () => {
    const w = await world();
    w.a.service.insurance.choose(w.m2, 2, w.m1);
    const ms = [w.m1, w.m2];
    w.a.service.insurance.flushOne(w.m2);
    const t0 = total(w.a, ms);
    const c0 = cash(w.a, w.m1);
    const got = closeAndSettle(w.a, w.m2); // 保費先扣、再領理賠；回傳的是淨變動
    w.a.service.insurance.flushOne(w.m2);
    const ins = insView(fin(w.a, w.m1));
    expect(ins.claims).toBeGreaterThan(0);
    expect(ins.advance).toBe(0);
    expect(cash(w.a, w.m1)).toBe(c0 + ins.premiums - ins.claims);
    expect(got).toBe(ins.claims - ins.premiums);
    expect(total(w.a, ms)).toBe(t0);
  });

  it("理賠（賠不起）：系統再保險墊付、保險公司進重整暫停承保；總資金只因墊付增加，還款後離開遊戲", async () => {
    const w = await world({ insurerCash: 10_000 }); // 準備金之外可動用現金只有 1 萬
    w.a.service.insurance.choose(w.m2, 2, w.m1);
    const ms = [w.m1, w.m2];
    const t0 = total(w.a, ms);
    closeAndSettle(w.a, w.m2);
    w.a.service.insurance.flushOne(w.m2);
    const ins = insView(fin(w.a, w.m1));
    expect(ins.advance).toBeGreaterThan(0);
    expect(ins.advancedTotal).toBe(ins.advance);
    // 總資金 = 起始 + 系統墊付（唯一的新錢）
    expect(total(w.a, ms)).toBe(t0 + ins.advance);
    // 重整中不收新單
    expect(() => w.a.service.insurance.choose(w.m3, 1, w.m1)).toThrow(/重整/);
    // 還款：每日從現金與準備金扣、離開遊戲
    const adv0 = ins.advance;
    const s1 = structuredClone(get(w.a, w.m1));
    const v1 = financeVentureOf(s1)!.v;
    insuranceDay(s1, v1, 99999, "finance");
    put(w.a, w.m1, s1);
    const after = insView(fin(w.a, w.m1));
    const repaid = adv0 - after.advance;
    expect(repaid).toBeGreaterThan(0);
    expect(after.repaidTotal).toBe(repaid);
    expect(total(w.a, ms)).toBe(t0 + ins.advancedTotal! - repaid);
  });

  it("被保人 7 天理賠上限：連續出事也領不超過上限", async () => {
    const w = await world();
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    let claimed = 0;
    for (let i = 0; i < 6; i++) {
      const s = structuredClone(get(w.a, w.m2));
      s.tick += 0; // 同一個 7 天窗口內
      const shop = s.shops.find((x) => x.mode === "direct")!;
      shop.day.revenue = 50_000_000;
      s.reports = [];
      noteClosure(s, shop, TICKS_PER_DAY);
      const before = (s.finance!.insHist ?? []).reduce((n, h) => n + h.amount, 0);
      financeDaily(s);
      const after = (s.finance!.insHist ?? []).reduce((n, h) => n + h.amount, 0);
      claimed += after - before;
      put(w.a, w.m2, s);
    }
    expect(claimed).toBeLessThanOrEqual(BIZ_INSURANCE[1]!.cap * INS.weekCapMult);
    expect(claimed).toBeGreaterThan(0);
  });
});

describe("保險公司不見了", () => {
  it("撤退金融業事業：被保人下一個 tick 改回霞生命保険，在途保費退回（錢不消失）", async () => {
    const w = await world();
    w.a.service.insurance.choose(w.m2, 1, w.m1);
    const s = structuredClone(get(w.a, w.m2));
    const f0 = s.funds;
    financeDaily(s); // 產生保費 outbox
    const paid = f0 - s.funds;
    put(w.a, w.m2, s);
    // 保險公司撤退事業
    const s1 = structuredClone(get(w.a, w.m1));
    const r = applyCommand(s1, { type: "withdrawVenture", kind: "finance" });
    expect(r.ok).toBe(true);
    put(w.a, w.m1, (r as { state: MallState }).state);
    const before = get(w.a, w.m2).funds;
    w.a.service.insurance.tick();
    const after = get(w.a, w.m2);
    expect(after.finance?.insurerMall).toBeUndefined();
    expect(after.funds - before).toBe(paid); // 保費退回
  });
});

describe("NPC 被保人", () => {
  it("最多 3 張、到期退場；現金變化＝保費−理賠；關閉承保不再收新單", () => {
    const v = { cash: 10_000_000, profit: 0, deep: { finance: { reserve: 100_000_000, ins: { ...newIns(), open: true, maxExposure: 100_000_000 } } } } as unknown as GState;
    const s = { tick: 0, ventures: { finance: v }, group: {}, funds: 0, log: [], today: {} } as unknown as MallState;
    const ins = () => insView(v);
    let peak = 0;
    for (let day = 0; day < 300; day++) {
      s.tick = day * TICKS_PER_DAY;
      insuranceDay(s, v, day, "finance");
      peak = Math.max(peak, Object.keys(ins().policies).length);
    }
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(INS.npcMax);
    expect(v.cash).toBe(10_000_000 + ins().premiums - ins().claims);
    expect(ins().premiums).toBeLessThan(INS.npcMax * 24 * BIZ_INSURANCE[2]!.premium * 300);
    ins().open = false;
    for (let day = 300; day < 330; day++) {
      s.tick = day * TICKS_PER_DAY;
      insuranceDay(s, v, day, "finance");
    }
    expect(Object.keys(ins().policies)).toHaveLength(0);
  });
});
