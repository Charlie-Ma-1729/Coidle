import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { callPolice, calmRowdy, rowdyStatement, startRowdy, tickRowdy } from "./sim/rowdy";
import { COMPETE_NEWBIE_MS, DISCLOSE_COST, DISCLOSE_MS, GUARDS, MOLE_SETTLE_MS, PROBE_MS, TAX_OFFICE_MS, POLICE_MS, ROWDY, ROWDY_SCALES, STARTER_QUESTS, UNDERCURRENT, WORLD_EPOCH_MS, dayOfTick, specialValueMult, specialView, directPenalty, gangFee, dailyWages, rowdyCost, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim/commands";
import { auditMall, groupDaily, scandalize } from "./sim/shady";
import { specialDaily } from "./sim/special";
import { calm } from "./testutil";

const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
const opened: ReturnType<typeof buildApp>[] = [];
beforeAll(() => {
  UNDERCURRENT.enabled = true;
});
afterAll(() => {
  UNDERCURRENT.enabled = false;
});
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});

async function setup(levels = [3, 3]) {
  clock.t = WORLD_EPOCH_MS + 86_400_000;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const users: { cookie: string; id: number }[] = [];
  for (const name of ["alice", "bob", "carol"].slice(0, levels.length)) {
    const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: name, password: "password123", displayName: name } });
    const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
    const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
    users.push({ cookie, id: me.user.id as number });
  }
  const malls = users.map((u, i) => a.service.createMall(u.id, `商場${i}`).mallId);
  calm(a.service, ...malls);
  clock.t += COMPETE_NEWBIE_MS + 1000;
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  malls.forEach((id, i) => {
    const s = structuredClone(a.service.sync(id));
    s.level = levels[i]!;
    s.funds = 50_000_000;
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    cache.set(id, s);
  });
  clock.t += 61_000;
  malls.forEach((id) => a.service.sync(id));
  const rnd = { v: 0.99 };
  (a.service.compete as unknown as { host: { rnd(): number } }).host.rnd = () => rnd.v;
  const send = () => a.app.inject({ method: "POST", url: `/api/malls/${malls[0]}/world/rowdy`, headers: { cookie: users[0]!.cookie }, payload: { target: `m:${malls[1]}` } });
  return { a, malls, users, send, rnd };
}

describe("派人鬧場", () => {
  it("扣費、影響對方、通知不透露出手者；和搶客共用保護期", async () => {
    const { a, malls, send } = await setup();
    const before = a.service.sync(malls[0]!).funds;
    expect((await send()).statusCode).toBe(200);
    expect(a.service.sync(malls[0]!).funds).toBeLessThanOrEqual(before - rowdyCost(3));
    const t = a.service.sync(malls[1]!);
    expect(t.rowdy).toMatchObject({ caught: false, scale: 2 });
    expect(t.rowdy!.until - t.rowdy!.from).toBe(ROWDY.ticks);
    expect(t.modifiers.some((m) => m.kind === "traffic" && m.tag === "rowdy")).toBe(true);
    expect(JSON.stringify(t.world.notices)).not.toContain("商場0");
    expect(a.service.compete.blocker(malls[0]!, a.service.world.entries().find((e) => e.key === `m:${malls[1]}`)!, 3)).toBeTruthy();
  });

  it("規模越大花越多；警察當場帶走人、查出主使就公開並賠償", async () => {
    const { a, malls, users, rnd } = await setup();
    const before = a.service.sync(malls[0]!).funds;
    const res = await a.app.inject({ method: "POST", url: `/api/malls/${malls[0]}/world/rowdy`, headers: { cookie: users[0]!.cookie }, payload: { target: `m:${malls[1]}`, scale: 3 } });
    expect(res.statusCode).toBe(200);
    expect(before - a.service.sync(malls[0]!).funds).toBeGreaterThanOrEqual(Math.round(rowdyCost(3) * ROWDY_SCALES[3].cost));
    // 對方收場（當場抓人）後，伺服器才決定查不查得出來
    const s = structuredClone(a.service.sync(malls[1]!));
    s.rowdy = { ...s.rowdy!, done: "arrested", caught: true, until: s.tick };
    (a.service as unknown as { cache: Map<number, MallState> }).cache.set(malls[1]!, s);
    rnd.v = 0;
    a.service.compete.tickIncidents();
    const funds = a.service.sync(malls[0]!).funds;
    clock.t += POLICE_MS + 1000;
    a.service.compete.tickIncidents();
    a.service.compete.tickIncidents(); // 只結算一次
    expect(JSON.stringify(a.service.sync(malls[1]!).world.notices)).toContain("商場0");
    expect(JSON.stringify(a.service.sync(malls[0]!).world.notices)).toContain("查出來");
    expect(funds - a.service.sync(malls[0]!).funds).toBeGreaterThan(0);
  });

  it("等級不足與總開關關閉都不能出手", async () => {
    const low = await setup([1, 1]);
    expect((await low.send()).statusCode).toBe(400);
    const off = await setup();
    UNDERCURRENT.enabled = false;
    expect((await off.send()).statusCode).toBe(400);
    UNDERCURRENT.enabled = true;
  });

  it("保全部要付薪水", async () => {
    const { a, malls } = await setup();
    const s = structuredClone(a.service.sync(malls[0]!));
    const base = dailyWages(s);
    const r = applyCommand(s, { type: "setGuard", level: 2 });
    if (!r.ok) throw new Error(r.error);
    expect(dailyWages(r.state)).toBe(base + GUARDS[2]!.wage);
  });
});

/** 社群上出現一則抱怨＝手上有線索 */
function complain(a: Awaited<ReturnType<typeof setup>>["a"], mallId: number, topic: "dirty" | "equipment") {
  a.service.community.addFact(a.service.world.view().entries.find((e) => e.key === `m:${mallId}`)!, topic, clock.t);
}

describe("做文章", () => {
  it("屬實的料傷得重、公關部壓低傷害；捏造的被查出來", async () => {
    const { a, malls, rnd } = await setup();
    rnd.v = 0.99;
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(malls[1]!));
    s.cleanliness = 20;
    s.localRep = 60;
    s.pr = 3;
    cache.set(malls[1]!, s);
    expect(() => a.service.compete.smear(malls[0]!, `m:${malls[1]}`, "dirty")).toThrow("沒有「環境髒亂」的線索");
    complain(a, malls[1]!, "dirty");
    a.service.compete.smear(malls[0]!, `m:${malls[1]}`, "dirty");
    const after = a.service.sync(malls[1]!);
    expect(after.smear).toBeDefined();
    expect(60 - after.localRep).toBeGreaterThan(0);
    expect(60 - after.localRep).toBeLessThan(4);
    expect(JSON.stringify(after.world.notices)).not.toContain("商場0");
  });

  it("對方沒出這個狀況就做不了文章，也不收錢", async () => {
    const { a, malls } = await setup();
    const funds = a.service.sync(malls[0]!).funds;
    expect(a.service.compete.smearIssues(`m:${malls[1]}`)).not.toContain("equipment");
    complain(a, malls[1]!, "equipment"); // 有人抱怨過（可能是舊的），但現在已經修好
    expect(() => a.service.compete.smear(malls[0]!, `m:${malls[1]}`, "equipment")).toThrow("沒有料可寫");
    expect(a.service.sync(malls[0]!).funds).toBe(funds);
  });
});


describe("水軍、法務、內線", () => {
  it("灌好評每天一次，被揭發口碑重挫", async () => {
    const { a, malls, rnd } = await setup([4, 4]);
    rnd.v = 0;
    a.service.compete.troll(malls[0]!, null);
    const up = a.service.sync(malls[0]!).localRep;
    expect(() => a.service.compete.troll(malls[0]!, null)).toThrow();
    clock.t += POLICE_MS + 1000;
    a.service.compete.tickIncidents();
    expect(a.service.sync(malls[0]!).localRep).toBeLessThan(up);
  });

  it("被洗負評後請律師追查，查到會通知是誰", async () => {
    const { a, malls, rnd } = await setup([4, 4]);
    rnd.v = 0.99;
    a.service.compete.troll(malls[0]!, `m:${malls[1]}`);
    rnd.v = 0;
    a.service.compete.disclose(malls[1]!);
    expect(() => a.service.compete.disclose(malls[1]!)).toThrow();
    clock.t += DISCLOSE_MS + 1000;
    a.service.compete.tickIncidents();
    expect(JSON.stringify(a.service.sync(malls[1]!).world.notices)).toContain("商場0");
  });

  it("沒人攻擊也能委任，照樣收費並回報沒查到；查完前不能再委任", async () => {
    const { a, malls } = await setup([4, 4]);
    const c = a.service.compete;
    const funds = () => a.service.sync(malls[1]!).funds;
    const before = funds();
    c.disclose(malls[1]!);
    expect(before - funds()).toBeGreaterThanOrEqual(DISCLOSE_COST);
    expect(() => c.disclose(malls[1]!)).toThrow("還在查");
    clock.t += DISCLOSE_MS + 60_000;
    expect(JSON.stringify(a.service.sync(malls[1]!).world.notices)).toContain("沒有查到");
    expect(c.traceBusy(malls[1]!)).toBe("");
  });

  it("水軍規模：越大越貴、越容易被查到", async () => {
    const { a, malls, rnd } = await setup([4, 4]);
    const funds = () => a.service.sync(malls[0]!).funds;
    rnd.v = 0.1;
    const before = funds();
    const big = a.service.compete.troll(malls[0]!, null, 0, 2).cost;
    expect(before - funds()).toBeGreaterThanOrEqual(big);
    expect(big).toBeGreaterThan(a.service.compete.troll(malls[1]!, null, 0, 0).cost);
    // 同一個亂數 0.1：鋪天蓋地（0.33）被查到、零星（0.075）沒有
    clock.t += 86_400_000 * 2;
    a.service.compete.tickIncidents();
    expect(JSON.stringify(a.service.sync(malls[0]!).world.notices)).toContain("雇水軍");
    expect(JSON.stringify(a.service.sync(malls[1]!).world.notices)).not.toContain("雇水軍假裝");
  });

  it("收買內線：成功拿到情報，失敗曝光", async () => {
    const ok = await setup([4, 4]);
    ok.rnd.v = 0;
    ok.a.service.compete.mole(ok.malls[0]!, `m:${ok.malls[1]}`);
    expect(ok.a.service.compete.leads(ok.malls[0]!, `m:${ok.malls[1]}`).report).toBeNull(); // 還沒混熟
    expect(() => ok.a.service.compete.mole(ok.malls[0]!, `m:${ok.malls[1]}`)).toThrow();
    clock.t += MOLE_SETTLE_MS + 1000;
    ok.a.service.compete.tickIncidents();
    expect(ok.a.service.compete.leads(ok.malls[0]!, `m:${ok.malls[1]}`).report).not.toBeNull();
    const bad = await setup([4, 4]);
    bad.rnd.v = 0.99;
    bad.a.service.compete.mole(bad.malls[0]!, `m:${bad.malls[1]}`);
    bad.a.service.compete.tickIncidents();
    expect(JSON.stringify(bad.a.service.sync(bad.malls[1]!).world.notices)).not.toContain("商場0"); // 還沒露餡
    clock.t += MOLE_SETTLE_MS + 1000;
    bad.a.service.compete.tickIncidents();
    expect(JSON.stringify(bad.a.service.sync(bad.malls[1]!).world.notices)).toContain("商場0");
  });
});

describe("走私與逃漏稅", () => {
  it("修正申告只付本稅加延滯，被查到要多付加算稅", async () => {
    const { a, malls } = await setup([5, 5]);
    const s = structuredClone(a.service.sync(malls[0]!));
    s.shady = { evade: 3, hidden: 1_000_000, hiddenTier: 3 };
    const amended = applyCommand(s, { type: "amendTax" });
    if (!amended.ok) throw new Error(amended.error);
    expect(s.funds - amended.state.funds).toBe(1_030_000);
    const caught = structuredClone(s);
    expect(auditMall(caught)).toBe(true);
    expect(caught.shady!.debt).toBe(1_400_000);
  });

  it("查到帳才能檢舉，檢舉後對方被查", async () => {
    const { a, malls, rnd } = await setup([5, 5]);
    expect(() => a.service.compete.tip(malls[0]!, `m:${malls[1]}`)).toThrow();
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(malls[1]!));
    s.shady = { evade: 3, hidden: 500_000, hiddenTier: 3 };
    cache.set(malls[1]!, s);
    rnd.v = 0;
    const key = `m:${malls[1]}`;
    a.service.compete.probe(malls[0]!, key);
    expect(a.service.compete.cases(malls[0]!, key).probe!.tier).toBeNull();
    expect(() => a.service.compete.tip(malls[0]!, key)).toThrow(); // 徵信社還沒回報
    clock.t += PROBE_MS + 1000;
    a.service.compete.tickIncidents();
    expect(a.service.compete.cases(malls[0]!, key).probe!.tier).toBe(3);
    a.service.compete.tip(malls[0]!, key);
    expect(a.service.sync(malls[1]!).shady!.debt ?? 0).toBe(0); // 國稅局還沒受理
    clock.t += TAX_OFFICE_MS + 1000;
    expect(a.service.sync(malls[1]!).shady!.debt).toBeGreaterThan(0);
  });
});

describe("人脈", () => {
  it("切割幫派會被糾纏；和幫派往來就進不了自治會", async () => {
    const { a, malls } = await setup([6, 6]);
    const s = structuredClone(a.service.sync(malls[0]!));
    const run = (st: MallState, cmd: Parameters<typeof applyCommand>[1]) => {
      const r = applyCommand(st, cmd);
      if (!r.ok) throw new Error(r.error);
      return r.state;
    };
    const withGang = run(s, { type: "joinTie", kind: "gang" });
    expect(applyCommand(withGang, { type: "joinTie", kind: "guild" }).ok).toBe(false);
    const out = run(withGang, { type: "quitTie", kind: "gang" });
    expect(out.ties?.gang).toBeUndefined();
    expect(out.rowdy).toBeDefined();
    expect(gangFee(0, 700)).toBe(gangFee(0, 7000));
    expect(directPenalty({ pref: "osaka", type: "shop", tier: "xl" }, true)).toBe(true);
    expect(directPenalty({ pref: "nagano", type: "shop", tier: "xl" }, true)).toBe(false);
  });

  it("有熟識官員才能請人關照對手", async () => {
    const { a, malls } = await setup([6, 6]);
    expect(() => a.service.compete.sic(malls[0]!, `m:${malls[1]}`)).toThrow();
  });
});

describe("事業招式", () => {
  const KINDS = ["finance", "logistics", "ads", "talent", "estate", "tech", "pharma", "food", "hotel", "rail", "energy", "staffing"] as const;
  async function base() {
    const { a, malls } = await setup();
    const s = structuredClone(a.service.sync(malls[0]!));
    (s as unknown as { ventures: unknown }).ventures = Object.fromEntries(KINDS.map((k) => [k, { last: { revenue: 100_000 }, cash: 10_000_000 }]));
    return s;
  }
  const cash = (s: MallState, k: string) => (s.ventures as unknown as Record<string, { cash: number }>)[k]!.cash;
  const act = (s: MallState, vkey: string, action: string, arg = 0) => {
    const r = applyCommand(s, { type: "ventureSpecial", vkey, action, arg });
    if (!r.ok) throw new Error(`${vkey} ${action}: ${r.error}`);
    return r.state;
  };

  it("十二個事業都有自己的畫面資料", () => {
    for (const k of KINDS) {
      const view = specialView(k, {}, { day: 1, base: 100_000, gang: false, scandal: false });
      expect(view.actions.length + (view.targets?.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it("每一招的錢和狀態照規則走", async () => {
    let s = await base();
    for (const [k, a, n] of [["finance", "mode", 2], ["logistics", "mode", 3], ["food", "mode", 2], ["staffing", "mode", 1], ["hotel", "mode", 1], ["tech", "mode", 1], ["energy", "mode", 1], ["estate", "start", 0], ["rail", "buy", 1], ["pharma", "polish", 0], ["ads", "job", 0]] as const) s = act(s, k, a, n);
    expect(cash(s, "estate")).toBe(10_000_000 - 300_000);
    expect(cash(s, "pharma")).toBe(10_000_000 + 800_000);
    expect(applyCommand(s, { type: "ventureSpecial", vkey: "ads", action: "job", arg: 0 }).ok).toBe(false);
    expect(specialValueMult(s.special, dayOfTick(s.tick))).toBe(1); // 剛打開還撐不了股價
    expect(specialValueMult(s.special, dayOfTick(s.tick) + 1)).toBeCloseTo(1.16);
    const day = dayOfTick(s.tick);
    for (let d = day + 1; d <= day + 70; d++) specialDaily(s, d);
    expect(s.special!.estate!.end).toBeUndefined();
    expect(s.special!.rail!.end).toBeUndefined();
    expect(s.special!.pharma!.end).toBeUndefined();
  });

  it("修數據再立刻更正一定是虧的；亂填的等級不會把資金弄壞", async () => {
    let s = await base();
    const before = cash(s, "pharma");
    s = act(act(s, "pharma", "polish"), "pharma", "recall");
    expect(cash(s, "pharma")).toBeLessThan(before);
    s.group = { name: "g", foundedTick: 0 } as MallState["group"];
    for (const type of ["setPolitics", "setHqLegal"] as const) expect(applyCommand(s, { type, level: "length" as unknown as number }).ok).toBe(false);
  });

  it("醜聞可以靠藝人事業壓下來；沒有醜聞就不能按", async () => {
    let s = await base();
    expect(applyCommand(s, { type: "ventureSpecial", vkey: "talent", action: "suppress" }).ok).toBe(false);
    s.scandal = dayOfTick(s.tick) + 5;
    s = act(s, "talent", "suppress");
    expect(s.special!.talent!.day).toBe(dayOfTick(s.tick));
  });
});

describe("集團層", () => {
  it("政界打點到改選為止；法務本部讓醜聞短一點", async () => {
    const { a, malls } = await setup();
    const s = structuredClone(a.service.sync(malls[0]!));
    s.group = { ...(s.group ?? { name: "測試", foundedTick: 0 }) } as MallState["group"];
    s.funds = 50_000_000;
    let r = applyCommand(s, { type: "setPolitics", level: 1 });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.politics!.until).toBeGreaterThan(0);
    expect(applyCommand(r.state, { type: "setPolitics", level: 1 }).ok).toBe(false);
    r = applyCommand(r.state, { type: "setHqLegal", level: 2 });
    if (!r.ok) throw new Error(r.error);
    scandalize(r.state, 10);
    expect(r.state.scandal).toBe(13);
    groupDaily(r.state, r.state.politics!.until);
    expect(r.state.politics).toBeUndefined();
  });

  it("沒有集團不能爆別人集團的料", async () => {
    const { a, malls } = await setup();
    expect(() => a.service.compete.expose(malls[0]!, `m:${malls[1]}`)).toThrow();
  });
});

describe("針對對手的事業招式", () => {
  async function actor() {
    const ctx = await setup([6, 6, 6]);
    (ctx.a.service as unknown as { mutate(id: number, fn: (s: MallState) => void): void }).mutate(ctx.malls[0]!, (s) => {
      (s as unknown as { ventures: unknown }).ventures = { tech: { last: { revenue: 100_000 }, cash: 1_000_000 }, staffing: { last: { revenue: 100_000 }, cash: 1_000_000 } };
    });
    return ctx;
  }

  it("駭帳拿得到帳務，之後沿用出手冷卻；事業對不上不能用", async () => {
    const { a, malls } = await actor();
    expect(() => a.service.specialTarget(malls[0]!, "tech", "spy", `m:${malls[1]}`)).toThrow();
    expect(a.service.specialTarget(malls[0]!, "tech", "hack", `m:${malls[1]}`).text).toContain("走私");
    expect(() => a.service.specialTarget(malls[0]!, "tech", "hack", `m:${malls[2]}`)).toThrow("冷卻");
  });

  it("臥底拿得到部門與往來", async () => {
    const { a, malls } = await actor();
    expect(a.service.specialTarget(malls[0]!, "staffing", "spy", `m:${malls[2]}`).text).toContain("保全");
  });
});

describe("收買內線潛伏", () => {
  it("成功後潛伏 3 個遊戲日、情報即時更新、最多兩家；曝光就中斷並扣名聲", async () => {
    const { a, malls, rnd } = await setup([4, 4]);
    rnd.v = 0.2;
    const key = `m:${malls[1]}`;
    expect(a.service.compete.leads(malls[0]!, key).report).toBeNull();
    a.service.compete.mole(malls[0]!, key);
    clock.t += MOLE_SETTLE_MS + 1000;
    a.service.compete.tickIncidents();
    expect(a.service.compete.leads(malls[0]!, key).report!.details[0]).toContain("清潔");
    expect(() => a.service.compete.mole(malls[0]!, key)).toThrow(); // 冷卻中，且內線還在
    clock.t += 4 * 3_600_000 + 1000;
    rnd.v = 0;
    a.service.compete.tickMoles();
    expect(a.service.compete.leads(malls[0]!, key).report).toBeNull();
    expect(JSON.stringify(a.service.sync(malls[0]!).world.notices)).toContain("內鬼被抓包");
  });
});

describe("自己鬧事自己寫", () => {
  it("鬧完場可以接著寫出去，只能一次；沒鬧過的人要有線索", async () => {
    const { a, malls, send } = await setup();
    const key = `m:${malls[1]}`;
    expect(a.service.compete.leads(malls[0]!, key).topics).not.toContain("rowdy");
    expect((await send()).statusCode).toBe(200);
    expect(a.service.compete.leads(malls[0]!, key).topics).toContain("rowdy");
    clock.t += 60_000;
    a.service.compete.smear(malls[0]!, key, "rowdy"); // 對方還在保護期也行
    expect(a.service.sync(malls[1]!).smear).toBeDefined();
    expect(a.service.compete.leads(malls[0]!, key).topics).not.toContain("rowdy");
    expect(() => a.service.compete.smear(malls[0]!, key, "rowdy")).toThrow();
  });
});

describe("鬧事的偵辦通知", () => {
  it.each([
    [0, "查出鬧場"],
    [0.99, "不肯供出主使"],
  ])("抓走人先說偵辦中，時間到告訴結果（亂數 %s）", async (roll, end) => {
    const { a, malls, rnd } = await setup();
    a.service.compete.rowdy(malls[0]!, `m:${malls[1]}`);
    const mine = () => a.service.sync(malls[1]!);
    (a.service as unknown as { mutate(id: number, fn: (s: MallState) => void): void }).mutate(malls[1]!, (s) => {
      s.rowdy!.done = "arrested";
    });
    rnd.v = roll;
    a.service.compete.tickIncidents();
    expect(JSON.stringify(mine().world.notices)).toContain("正在偵辦");
    expect(JSON.stringify(mine().world.notices)).not.toContain(end);
    clock.t += POLICE_MS + 1000;
    a.service.compete.tickIncidents();
    expect(JSON.stringify(mine().world.notices)).toContain(end);
  });
});

describe("鬧事中的應對", () => {
  async function riot(guard: 0 | 3 = 0) {
    const { a, malls } = await setup();
    const s = structuredClone(a.service.sync(malls[0]!));
    s.guard = guard;
    startRowdy(s, { id: 1, scale: 2, c: 1, gang: false });
    const run = (ticks: number) => {
      for (let i = 0; i < ticks && !s.rowdy!.done; i++) {
        s.tick++;
        tickRowdy(s);
      }
    };
    return { s, run };
  }

  it("沒人報警：鬧大後有店停業，鬧滿一天才散，店重新開張", async () => {
    const { s, run } = await riot();
    expect(s.rowdy!.police).toBeUndefined();
    const clean = s.cleanliness;
    run(ROWDY.escalateTicks);
    expect(s.rowdy!.closed!.length).toBe(1);
    const closed = s.rowdy!.closed![0]!;
    expect(s.slots.find((x) => x.shopId === closed)!.zone).toBe(s.rowdy!.zone); // 停業的是那群人所在那層的店
    run(ROWDY.ticks);
    expect(s.rowdy!.done).toBe("left");
    expect(s.cleanliness).toBeLessThan(clean);
    expect(s.shops.find((x) => x.id === closed)!.closedUntilTick).toBeLessThanOrEqual(s.tick);
    expect(s.modifiers.some((m) => m.kind === "traffic" && m.tag === "rowdy")).toBe(false);
  });

  it("早到的警察只能勸離，鬧大後才抓得到人", async () => {
    const early = await riot();
    expect(callPolice(early.s)).toBeNull();
    expect(callPolice(early.s)).toBeTruthy();
    early.s.rowdy!.police!.at = early.s.tick + 4;
    early.run(ROWDY.ticks);
    expect(early.s.rowdy!.done).toBe("persuaded");
    expect(early.s.rowdy!.record).toBe(false);
    const late = await riot();
    late.run(ROWDY.escalateTicks);
    callPolice(late.s);
    late.run(ROWDY.ticks);
    expect(late.s.rowdy!.done).toBe("arrested");
    expect(late.s.rowdy!.returnAt).toBeUndefined();
  });

  it("回頭最多一次；店長出面要花錢且只能一次；公開說明只算一次", async () => {
    const { s, run } = await riot();
    const funds = s.funds;
    expect(calmRowdy(s)).toBeNull();
    expect(calmRowdy(s)).toBeTruthy();
    expect(s.funds).toBe(funds - ROWDY.calmCost * s.level);
    const rep = s.localRep;
    rowdyStatement(s, true);
    const after = s.localRep;
    rowdyStatement(s, true);
    expect(after).toBeGreaterThan(rep);
    expect(s.localRep).toBe(after);
    run(ROWDY.ticks);
    s.rowdy!.returnAt = s.tick;
    tickRowdy(s);
    expect(s.rowdy).toMatchObject({ returned: true });
    expect(s.rowdy!.done).toBeUndefined();
    run(ROWDY.ticks);
    expect(s.rowdy!.returnAt).toBeUndefined();
  });
});
