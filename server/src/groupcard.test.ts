import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GROUP_CARD, GROUP_HOLDING, HOLDING, STARTER_QUESTS, STATIONS, TICKS_PER_DAY, WORLD_EPOCH_MS, newMemberState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";
import { applyCommand } from "./sim/commands";
import { applyMail } from "./sim/mail";
import { earnPoints, membersDaily } from "./sim/members";

// 集團共用會員（docs/group-membership.md）：連結、跨店清算的資金守恆、離開時的處理

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + DAY };
const opened: ReturnType<typeof buildApp>[] = [];
beforeEach(() => {
  GROUP_HOLDING.enabled = true;
});
afterEach(async () => {
  GROUP_HOLDING.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});

type A = ReturnType<typeof buildApp>;
function set(a: A, id: number, patch: Partial<MallState>) {
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = Object.assign(structuredClone(a.service.sync(id)), patch);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  cache.set(id, s);
}
function patchMembers(a: A, id: number, patch: Record<string, unknown>) {
  const cur = a.service.sync(id);
  set(a, id, { members: { ...(cur.members ?? newMemberState()), ...patch } as never });
}

async function world() {
  clock.t = WORLD_EPOCH_MS + DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "alice", password: "password123", displayName: "alice" } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const uid = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
  const A = a.service.createMall(uid, "甲商場").mallId;
  calm(a.service, A);
  set(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
  a.repo.vouchAllMembers();
  a.repo.addCash(uid, HOLDING.fee + 5_000_000_000);
  const h = a.service.holding;
  const app = h.createApp(uid, "測試集團", []);
  h.setContributions(app, uid, [{ mallId: A, shares: 10_000 }]);
  const gid = h.confirm(app, uid)!;
  const hq = a.repo.hqOfGroup(gid)!;
  h.requestCapital(gid, uid, 3_000_000_000);
  const B = a.service.openGroupMall(gid, uid, "乙商場", STATIONS[0]!.id).mallId;
  calm(a.service, B);
  return { a, uid, A, B, gid, hq };
}

describe("集團共用會員", () => {
  it("掌權者設定回饋率：過半商場連結、單店回饋率被鎖住；要先有會員科技、調整有冷卻", async () => {
    const { a, uid, A, B, gid, hq } = await world();
    expect(() => a.service.setGroupCard(gid, uid, 3)).toThrow(/會員與點數系統/);
    patchMembers(a, A, { count: 400, rate: 1 });
    expect(() => a.service.setGroupCard(gid, uid + 999, 3)).toThrow(/掌權者/);
    expect(() => a.service.setGroupCard(gid, uid, 4)).toThrow(/無效/);
    a.service.setGroupCard(gid, uid, 3);
    expect(() => a.service.setGroupCard(gid, uid, 5)).toThrow(/隔一個遊戲日/);
    const sa = a.service.sync(A);
    const sb = a.service.sync(B);
    expect(sa.members?.link).toMatchObject({ groupId: gid, rate: 3 });
    expect(sb.members?.link).toMatchObject({ groupId: gid, rate: 3 });
    expect(sb.members!.link!.pool).toBe(Math.min(Math.floor(400 * GROUP_CARD.crossShare), 150)); // B 自己沒會員：被小店上限擋下
    expect(applyCommand(sa, { type: "setMembership", rate: 2 }).ok).toBe(false);
    const report = a.service.sync(hq).hq!.card!;
    expect(report.map((r) => r.id).sort()).toEqual([A, B].sort());
    expect(report.every((r) => r.linked)).toBe(true);
    clock.t += DAY;
    a.service.setGroupCard(gid, uid, 0);
    expect(a.service.sync(A).members?.link).toBeUndefined();
    expect(a.service.sync(A).members?.rate).toBe(1); // 退回自己原本的設定
  });

  it("跨店清算：發點數的商場付全額，友店按會員數分到，總和守恆（沒有友店退回自己）", async () => {
    const { a, uid, A, B, gid } = await world();
    patchMembers(a, A, { count: 800, rate: 1, points: 1_000_000 });
    patchMembers(a, B, { count: 300 });
    a.service.setGroupCard(gid, uid, 2);
    // 暖身期過後友店加成才滿
    clock.t += (GROUP_CARD.rampDays + 1) * DAY;
    calm(a.service, A);
    calm(a.service, B);
    const sA = structuredClone(a.service.sync(A));
    const fundsA = sA.funds;
    const fundsB = a.service.sync(B).funds;
    const ptsA = sA.members!.points;
    const outBefore = sA.members!.outbox ?? 0; // 追趕時前幾天的清算還沒被伺服器取走
    membersDaily(sA);
    const redeemed = sA.members!.lastDayRedeemed;
    const cross = (sA.members!.outbox ?? 0) - outBefore;
    expect(redeemed).toBeGreaterThan(0);
    expect(cross).toBeGreaterThan(0);
    expect(cross).toBeLessThanOrEqual(Math.round(redeemed * GROUP_CARD.maxCross));
    expect(sA.funds).toBe(fundsA - redeemed); // 全額由發點數的商場付
    expect(ptsA - sA.members!.points).toBeGreaterThanOrEqual(redeemed); // 點數仍是它自己的負債
    // 取代伺服器的寄信流程：outbox → gcard_clear → 友店收下
    const sB = structuredClone(a.service.sync(B));
    applyMail(sB, { id: 1, kind: "gcard_clear", payload: { amount: cross } });
    expect(sB.funds).toBe(fundsB + cross);
    expect(sB.today.rentIncome).toBeGreaterThanOrEqual(cross);
    expect(sB.members!.totalCleared).toBe(cross);
    expect(sB.totalRevenue).toBe(a.service.sync(B).totalRevenue); // 不算營收：不能刷等級
    // 一進一出：集團合計只少了「在自家兌換的折扣」那一部分
    expect(sA.funds - fundsA + (sB.funds - fundsB)).toBe(-(redeemed - cross));
  });

  it("伺服器週期：outbox 取走並寄 gcard_clear 給友店；總額與取走的相等", async () => {
    const { a, uid, A, B, gid } = await world();
    patchMembers(a, A, { count: 500, rate: 1 });
    patchMembers(a, B, { count: 500 });
    a.service.setGroupCard(gid, uid, 2);
    patchMembers(a, A, { outbox: 12_345 });
    (a.service as unknown as { settleGroupCards(): void }).settleGroupCards();
    expect(a.service.sync(A).members?.outbox).toBeUndefined();
    const mails = a.repo.db.prepare("SELECT to_mall, kind, payload, at_tick FROM mall_mailbox WHERE kind = 'gcard_clear'").all() as { to_mall: number; payload: string; at_tick: number | null }[];
    expect(mails.map((m) => m.to_mall)).toEqual([B]);
    expect(JSON.parse(mails[0]!.payload).amount).toBe(12_345);
    expect(mails[0]!.at_tick).not.toBeNull();
  });

  it("持股掉到過半以下：連結拿掉、未寄出的清算作廢、已發點數仍是自己的負債", async () => {
    const { a, uid, A, B, gid } = await world();
    patchMembers(a, B, { count: 100, rate: 1, points: 50_000 });
    a.service.setGroupCard(gid, uid, 2);
    expect(a.service.sync(B).members?.link).toBeDefined();
    patchMembers(a, B, { outbox: 999 });
    // 集團賣掉乙商場的股份：模擬持股變成不過半
    a.repo.db.prepare("UPDATE hgroup_malls SET shares = 1 WHERE group_id = ? AND mall_id = ?").run(gid, B);
    const sb = a.service.sync(B);
    expect(sb.members?.link).toBeUndefined();
    expect(sb.members?.outbox).toBeUndefined();
    expect(sb.members?.points).toBe(50_000);
    expect(a.service.sync(A).members?.link?.pool ?? 0).toBeLessThanOrEqual(150);
  });

  it("單店發點數不受影響：沒連結時 earnPoints 照舊", async () => {
    const { a, A } = await world();
    patchMembers(a, A, { count: 1500, rate: 3 });
    const s = structuredClone(a.service.sync(A));
    earnPoints(s, 1_000_000);
    expect(Math.round(s.members!.points)).toBe(Math.round(1_000_000 * 0.5 * 0.03));
  });
});
