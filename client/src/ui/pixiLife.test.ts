import { describe, expect, it, beforeEach } from "vitest";
import { lifeBegin, lifeEnd, lifeReset, lifeStats, retireApp, type LifeApp } from "./pixiLife";

const fake = () => {
  const calls: string[] = [];
  const app: LifeApp & { calls: string[] } = {
    calls,
    ticker: { stop: () => calls.push("stop") },
    canvas: { remove: () => calls.push("remove") } as unknown as HTMLCanvasElement,
    resizeTo: {},
    destroy: () => calls.push("destroy"),
  };
  return app;
};
const mount = (a: LifeApp) => {
  lifeBegin();
  lifeEnd(a);
};

describe("Pixi Application 生命週期", () => {
  beforeEach(lifeReset);

  it("只有一個在活：直接銷毀", () => {
    const a = fake();
    mount(a);
    retireApp(a, true);
    expect(a.calls).toContain("destroy");
    expect(lifeStats()).toEqual({ live: 0, pending: 0, parked: 0 });
  });

  it("還有別的在活：只封存不銷毀；最後一個退場時一起銷毀", () => {
    const a = fake();
    const b = fake();
    mount(a);
    mount(b);
    retireApp(a, true);
    expect(a.calls).toEqual(["stop", "remove"]);
    expect(a.resizeTo).toBeNull();
    expect(lifeStats().parked).toBe(1);
    retireApp(b, true);
    expect(a.calls).toContain("destroy");
    expect(b.calls).toContain("destroy");
    expect(lifeStats()).toEqual({ live: 0, pending: 0, parked: 0 });
  });

  it("建立中的（init 還沒完成）也算還有人在活", () => {
    const a = fake();
    mount(a);
    lifeBegin(); // 新場景正在建
    retireApp(a, true);
    expect(a.calls).not.toContain("destroy");
    const c = fake();
    lifeEnd(c);
    retireApp(c, true);
    expect(a.calls).toContain("destroy");
  });

  it("建立失敗或放棄也會結算，不會卡住封存的", () => {
    const a = fake();
    mount(a);
    lifeBegin();
    retireApp(a, true);
    lifeEnd(null);
    expect(a.calls).toContain("destroy");
  });
});
