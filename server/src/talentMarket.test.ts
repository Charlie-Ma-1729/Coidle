import { afterEach, describe, expect, it } from "vitest";
import { WORLD_EPOCH_MS, wantSplit, type GState, type MallState, type TalentArtist, type TalentDeep } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 藝人跳槽：自己決定、不問事務所；走掉的人可能找上別的玩家自薦。

const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});

const artist = (id: string, over: Partial<TalentArtist> = {}): TalentArtist => ({ id, area: "singer", pop: 40, skill: 50, pot: 60, stamina: 90, morale: 70, loyalty: 60, since: -100, end: 1e9, split: 0.7, ...over });

async function world() {
  clock.t = WORLD_EPOCH_MS + 86_400_000;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const make = async (name: string, artists: TalentArtist[]) => {
    const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: name, password: "password123", displayName: name } });
    const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
    const uid = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
    const mall = a.service.createMall(uid, `${name}商場`).mallId;
    calm(a.service, mall);
    const s = structuredClone(a.service.sync(mall));
    (s as { ventures?: unknown }).ventures = { talent: { since: 0, assets: { rehearsal: 4 }, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 1e12, deep: { talent: { area: "singer", artists } } } };
    cache.set(mall, s);
    return { uid, mall, cookie };
  };
  const deep = (mall: number) => (a.service.sync(mall).ventures as unknown as Record<string, GState>).talent!.deep!.talent as TalentDeep;
  const days = (n: number, mall: number) => {
    for (let i = 0; i < n; i++) {
      clock.t += 4 * 3_600_000;
      a.service.sync(mall);
    }
  };
  return { a, make, deep, days };
}

describe("藝人跳槽", () => {
  it("不滿要累積一陣子才會走；顧好的不走", async () => {
    const { make, deep, days } = await world();
    const x = await make("alice", [artist("singer-001", { loyalty: 40, split: 0.4 }), artist("singer-002", { loyalty: 80, split: 0.75 })]);
    days(10, x.mall);
    expect(deep(x.mall).artists!.map((m) => m.id)).toEqual(["singer-001", "singer-002"]);
    expect(deep(x.mall).artists![0]!.grudge).toBeGreaterThan(0);
    days(80, x.mall);
    expect(deep(x.mall).artists!.map((m) => m.id)).toEqual(["singer-002"]);
  });
  it("出走的藝人會找上別的玩家，開到期望分成才收得下", async () => {
    const { a, make, deep, days } = await world();
    const x = await make("alice", Array.from({ length: 8 }, (_, i) => artist(`singer-00${i + 1}`, { loyalty: 5, split: 0.4 })));
    const y = await make("bobby", []);
    days(90, x.mall);
    // 對方商場先追上時鐘（自薦只停留 10 天）
    for (let i = 0; i < 200; i++) a.service.sync(y.mall);
    a.service.talentMarket.tick();
    const w = deep(y.mall).walkins!.find((q) => q.from !== "")!;
    expect(w).toBeTruthy();
    const send = (split: number) => a.app.inject({ method: "POST", url: `/api/malls/${y.mall}/commands`, headers: { cookie: y.cookie }, payload: { command: { type: "ventureAct", kind: "talent", action: "signWalkin", args: { id: w.a.id, split } } } });
    expect((await send(0.4)).statusCode).not.toBe(200);
    expect((await send(wantSplit(w.a))).statusCode).toBe(200);
    expect(deep(y.mall).artists!.map((m) => m.id)).toContain(w.a.id);
  });
});
