import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_LIMIT, effectiveLimit, scopeOf } from "@coidle/shared";
import { buildApp } from "./app";

// 商場內授權：沒被授權的維持現狀；被授權的成員受職能與核決額度限制；超額進待核准，掌權者核准後才生效。

const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
const make = () => {
  const b = buildApp({ config: { dbPath: ":memory:" }, now: () => Date.UTC(2026, 10, 24) });
  opened.push(b);
  return b;
};
type App = ReturnType<typeof make>;

async function reg(a: App, username: string, displayName = username) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName } });
  const c = res.cookies.find((x) => x.name === "coidle_sid");
  return `coidle_sid=${c!.value}`;
}
const post = (a: App, cookie: string, url: string, payload: unknown = {}) => {
  a.repo.vouchAllMembers();
  return a.app.inject({ method: "POST", url, headers: { cookie }, payload: payload as object });
};
const get = (a: App, cookie: string, url: string) => a.app.inject({ method: "GET", url, headers: { cookie } });

async function team(a: App) {
  const owner = await reg(a, "owner", "創辦人");
  const { id, inviteCode } = (await post(a, owner, "/api/malls", { name: "測試商場" })).json();
  const friend = await reg(a, "friend", "朋友");
  await post(a, friend, "/api/malls/join", { code: inviteCode });
  const info = (await get(a, owner, `/api/malls/${id}`)).json();
  const friendId = info.members.find((m: { displayName: string }) => m.displayName === "朋友").userId as number;
  a.repo.setShares(id, friendId, 100); // 要有股份才能經營
  return { owner, friend, friendId, id: id as number };
}
const cmd = (a: App, cookie: string, id: number, command: object) => post(a, cookie, `/api/malls/${id}/commands`, { command });
const perm = (a: App, cookie: string, id: number, uid: number, body: object) => post(a, cookie, `/api/malls/${id}/perms/${uid}`, body);

describe("scopes and limits", () => {
  it("classifies commands: scale-and-direction decisions are authority-only, money is finance, the rest is operations", () => {
    expect(scopeOf("buildShop")).toBe("authority");
    expect(scopeOf("expandZone")).toBe("authority");
    expect(scopeOf("foundGroup")).toBe("authority");
    expect(scopeOf("takeLoan")).toBe("fin");
    expect(scopeOf("repayLoan")).toBe("fin");
    expect(scopeOf("setPrice")).toBe("ops");
    expect(scopeOf("startRnd")).toBe("ops");
    expect(scopeOf("touch")).toBe("free");
  });

  it("the limit is the smaller of the set amount and a tenth of cash", () => {
    expect(effectiveLimit(1_000_000, 50_000_000)).toBe(1_000_000);
    expect(effectiveLimit(1_000_000, 3_000_000)).toBe(300_000);
    expect(effectiveLimit(1_000_000, -5)).toBe(0);
  });
});

describe("delegation", () => {
  it("members without a grant keep working as before (nothing changes for existing malls)", async () => {
    const a = make();
    const t = await team(a);
    const ok = await cmd(a, t.friend, t.id, { type: "setHours", open: 9, close: 20 });
    expect(ok.statusCode).toBe(200);
  });

  it("0 股的成員不能被授權、也不列在授權名單", async () => {
    const a = make();
    const t = await team(a);
    a.repo.setShares(t.id, t.friendId, 0);
    const res = await perm(a, t.owner, t.id, t.friendId, { ops: "decide", fin: "decide" });
    expect(res.statusCode).toBe(409);
    expect((await get(a, t.owner, `/api/malls/${t.id}/perms`)).json().members).toEqual([]);
  });

  it("only the controller can grant or revoke; the grant shows up in the view", async () => {
    const a = make();
    const t = await team(a);
    expect((await perm(a, t.friend, t.id, t.friendId, { ops: "operate", fin: "view" })).statusCode).toBe(403);
    const granted = await perm(a, t.owner, t.id, t.friendId, { ops: "operate", fin: "view" });
    expect(granted.statusCode).toBe(200);
    expect(granted.json().members.find((m: { userId: number }) => m.userId === t.friendId).perm).toMatchObject({ ops: "operate", fin: "view", opsLimit: DEFAULT_LIMIT.ops });
    expect((await get(a, t.friend, `/api/malls/${t.id}/perms`)).json().mine).toMatchObject({ ops: "operate" });
    expect((await perm(a, t.owner, t.id, t.friendId, { ops: "nope", fin: "view" })).statusCode).toBe(400);
    expect((await perm(a, t.owner, t.id, t.friendId, { ops: "decide", fin: "view", opsLimit: -1 })).statusCode).toBe(400);
    const cleared = await perm(a, t.owner, t.id, t.friendId, { clear: true });
    expect(cleared.json().members.find((m: { userId: number }) => m.userId === t.friendId).perm).toBeNull();
  });

  it("a granted member cannot make scale-and-direction decisions, and view-only members cannot operate", async () => {
    const a = make();
    const t = await team(a);
    await perm(a, t.owner, t.id, t.friendId, { ops: "decide", fin: "view" });
    const build = await cmd(a, t.friend, t.id, { type: "expandZone", zone: "f1" });
    expect(build.statusCode).toBe(403);
    expect(build.json().error).toContain("只有");
    expect((await cmd(a, t.friend, t.id, { type: "setHours", open: 9, close: 20 })).statusCode).toBe(200); // 營運決裁：日常不受限
    // 財務只有檢視：不能還款或投保
    const fin = await cmd(a, t.friend, t.id, { type: "setInsurance", level: 1 });
    expect(fin.statusCode).toBe(403);
    expect(fin.json().error).toContain("檢視");
    await perm(a, t.owner, t.id, t.friendId, { ops: "view", fin: "view" });
    expect((await cmd(a, t.friend, t.id, { type: "setHours", open: 8, close: 21 })).statusCode).toBe(403);
    expect((await cmd(a, t.friend, t.id, { type: "touch" })).statusCode).toBe(200); // 不影響經營的照樣可以
  });

  it("over-limit commands wait for approval; the controller approves, it runs as the requester; rejecting drops it", async () => {
    const a = make();
    const t = await team(a);
    await perm(a, t.owner, t.id, t.friendId, { ops: "operate", fin: "view", opsLimit: 1 });
    const big = await cmd(a, t.friend, t.id, { type: "upgradeShop", shopId: a.service.getState(t.id, false).shops[0]!.id });
    expect(big.statusCode).toBe(422);
    expect(big.json().error).toContain("核准");
    const view = (await get(a, t.owner, `/api/malls/${t.id}/perms`)).json();
    const pending = view.approvals.filter((x: { status: string }) => x.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ userName: "朋友", domain: "ops" });
    // 申請人自己看得到自己的，但不能核准
    expect((await get(a, t.friend, `/api/malls/${t.id}/perms`)).json().approvals).toHaveLength(1);
    expect((await post(a, t.friend, `/api/malls/${t.id}/approvals/${pending[0].id}`, { approve: true })).statusCode).toBe(403);
    // 駁回
    const rej = await post(a, t.owner, `/api/malls/${t.id}/approvals/${pending[0].id}`, { approve: false });
    expect(rej.json().approvals[0].status).toBe("rejected");
    expect((await post(a, t.owner, `/api/malls/${t.id}/approvals/${pending[0].id}`, { approve: true })).statusCode).toBe(400); // 已處理過
    // 再送一次、這次核准：真的執行
    const before = a.service.getState(t.id, false);
    await cmd(a, t.friend, t.id, { type: "upgradeShop", shopId: before.shops[0]!.id });
    const id2 = (await get(a, t.owner, `/api/malls/${t.id}/perms`)).json().approvals.find((x: { status: string }) => x.status === "pending").id;
    const ok = await post(a, t.owner, `/api/malls/${t.id}/approvals/${id2}`, { approve: true });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().approvals.find((x: { id: number }) => x.id === id2).status).toBe("approved");
    const after = a.service.getState(t.id, false);
    expect(after.funds).toBeLessThan(before.funds);
    expect(after.builds.length).toBeGreaterThan(before.builds.length);
  });

  it("revoking or removing a member voids their pending requests", async () => {
    const a = make();
    const t = await team(a);
    await perm(a, t.owner, t.id, t.friendId, { ops: "operate", fin: "view", opsLimit: 1 });
    await cmd(a, t.friend, t.id, { type: "upgradeShop", shopId: a.service.getState(t.id, false).shops[0]!.id });
    await perm(a, t.owner, t.id, t.friendId, { clear: true });
    const view = (await get(a, t.owner, `/api/malls/${t.id}/perms`)).json();
    expect(view.approvals.every((x: { status: string }) => x.status !== "pending")).toBe(true);
  });

  it("「無」等級不能操作、商場資訊帶等級；超過額度時只推播給掌權者", async () => {
    const a = make();
    const t = await team(a);
    const sent: { cat: string; userId?: number }[] = [];
    a.service.setNotifier({ notifyAlerts: (_m, list) => void sent.push(...list) });
    await perm(a, t.owner, t.id, t.friendId, { ops: "none", fin: "view" });
    const info = (await a.app.inject({ method: "GET", url: `/api/malls/${t.id}`, headers: { cookie: t.friend } })).json();
    expect(info.myPerm).toEqual({ ops: "none", fin: "view" });
    expect((await cmd(a, t.friend, t.id, { type: "setHours", open: 10, close: 22 })).statusCode).toBe(403);
    expect(sent.filter((x) => x.cat === "approval")).toHaveLength(0);
    await perm(a, t.owner, t.id, t.friendId, { ops: "operate", fin: "view", opsLimit: 1 });
    await cmd(a, t.friend, t.id, { type: "upgradeShop", shopId: a.service.getState(t.id, false).shops[0]!.id });
    expect(sent.filter((x) => x.cat === "approval")).toEqual([expect.objectContaining({ userId: a.service.authorityOf(t.id) })]);
  });
});
