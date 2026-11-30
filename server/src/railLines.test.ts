import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, RAIL_LINE_BY_ID, STARTER_QUESTS, type GState, type MallState } from "@coidle/shared";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";
import { applyCommand, createInitialState, type Command } from "./sim";
import { saleBlocker } from "./world/ventureSale";
import { RailLineService } from "./world/railLines";
import type { JvHost } from "./world/jv";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
function mall(seed: number): MallState {
  let s = createInitialState(seed, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 2_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: `集團${seed}` });
  s = apply(s, { type: "foundVenture", kind: "rail" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "rail", amount: 100_000_000 });
}
const rail = (s: MallState): GState => (s.ventures as Record<string, GState>).rail!;

function setup() {
  const states = new Map<number, MallState>([[1, mall(1)], [2, mall(2)]]);
  const host: JvHost = {
    peek: (id: number) => states.get(id)!,
    mutate: (id: number, fn: (s: MallState) => void) => fn(states.get(id)!),
    deliver: () => undefined,
    assertCanInteract: () => undefined,
    related: () => false,
    assertInWorld: () => undefined,
  } as unknown as JvHost;
  const repo = new Repo(openDb(":memory:"));
  let t = 1000;
  const svc = new RailLineService(repo, () => t++, host, (id) => `商場${id}`);
  return { states, svc, repo };
}

describe("私鐵路線登記", () => {
  it("每條線只有一家：先到先得、別人領不到；一個事業只能一條線", () => {
    const { states, svc } = setup();
    const lines = svc.claim(1, "rail", "kotou");
    expect(lines.find((l) => l.id === "kotou")!.owner).toMatchObject({ kind: "group", mine: true, vkey: "rail" });
    expect(rail(states.get(1)!).deep!.rail).toMatchObject({ line: "kotou" });
    expect(() => svc.claim(2, "rail", "kotou")).toThrow(/已經有人/);
    expect(() => svc.claim(1, "rail", "ikoma")).toThrow(/已經有路線/);
    // 別人看到的是「別家」，不是我的
    const other = svc.list(2).find((l) => l.id === "kotou")!;
    expect(other.owner).toMatchObject({ kind: "group", mine: false });
    expect(other.owner!.vkey).toBeUndefined();
    // 另一條空線還是領得到
    expect(svc.claim(2, "rail", "ikoma").find((l) => l.id === "ikoma")!.owner!.mine).toBe(true);
  });
  it("上市私鐵占用的線領不到，列表上標示公司名且全線通車", () => {
    const { svc } = setup();
    expect(() => svc.claim(1, "rail", "hokurei_main")).toThrow(/上市/);
    const l = svc.list(1).find((x) => x.id === "minato_harbor")!;
    expect(l.owner).toEqual({ kind: "listed", name: "湊電鉄グループ" });
    expect(l.segs).toBe(RAIL_LINE_BY_ID.minato_harbor!.nodes.length - 1);
    expect(() => svc.claim(1, "rail", "nope")).toThrow(/沒有這條路線/);
    expect(() => svc.claim(1, "stuff", "kotou")).toThrow(/鐵道事業/);
  });
  it("扣許可費；資金不足領不到而且不留登記", () => {
    const { states, svc, repo } = setup();
    const cash = rail(states.get(2)!).cash!;
    svc.claim(2, "rail", "izan");
    expect(rail(states.get(2)!).cash).toBe(cash - RAIL_LINE_BY_ID.izan!.license);
    rail(states.get(1)!).cash = 1000;
    expect(() => svc.claim(1, "rail", "kotou")).toThrow(/資金不足/);
    expect(repo.railLineGet("kotou")).toBeUndefined();
  });
  it("事業撤退後登記過期：路線自動回到空線，別人可以領", () => {
    const { states, svc } = setup();
    svc.claim(1, "rail", "umikaze");
    delete (states.get(1)!.ventures as Record<string, GState>).rail;
    expect(svc.list(2).find((l) => l.id === "umikaze")!.owner).toBeUndefined();
    expect(svc.claim(2, "rail", "umikaze").find((l) => l.id === "umikaze")!.owner!.mine).toBe(true);
  });
  it("領了路線的事業不能出售（許可不能轉讓）", () => {
    const { states, svc } = setup();
    const s = states.get(1)!;
    rail(s).since = -999;
    expect(saleBlocker(s, "rail")).toBeNull();
    svc.claim(1, "rail", "seiban");
    expect(saleBlocker(s, "rail")).toMatch(/許可不能轉讓/);
  });
});
