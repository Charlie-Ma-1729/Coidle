// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render } from "preact";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { energyDaily, initEnergyDeep, siteApply, unitBuild, type EnergyEnv } from "../../../../shared/src/game/deep/energyCore";
import { EnergyScene } from "./EnergyScene";

const base = (deep?: object): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, cash: 1e8, deep: deep ? { energy: deep } : undefined });
const mount = (v: GState): HTMLElement => {
  const el = document.createElement("div");
  render(<EnergyScene s={{ tick: 288 * 20000, level: 6, funds: 1e8 } as unknown as PublicMallState} spec={{} as VentureSpec} v={v} vkey="energy" />, el);
  return el;
};
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
const openReport = async (el: HTMLElement): Promise<void> => {
  [...el.querySelectorAll("button")].find((b) => b.textContent === "報表與設定")!.click();
  await tick();
};
const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

describe("EnergyScene", () => {
  it("舊電力事業（沒有深度狀態）顯示說明、不壞", () => {
    const el = mount(base());
    expect(el.textContent).toContain("舊版");
  });
  it("新事業：顯示資格、申請場址清單；有日報後畫出 24 小時曲線與明細", async () => {
    const e = initEnergyDeep();
    const first = mount(base(e));
    expect(first.querySelector(".en-map")).not.toBeNull(); // 動態場景在最上面
    await openReport(first);
    let t = first.textContent!;
    expect(t).toContain("小規模發電者");
    expect(t).toContain("古賀原遊休地");
    let cash = 1e10;
    const env: EnergyEnv = { seed: 1, salt: 9, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
    siteApply(e, env, { pool: "s_kitashio" }, START);
    unitBuild(e, env, { site: "s_kitashio", type: "solar", n: 4 }, START);
    for (let d = START; d < START + 20; d++) energyDaily(e, env, d);
    const el = mount(base(e));
    await openReport(el);
    t = el.textContent!;
    expect(t).toContain("北潮港倉庫屋頂");
    expect(t).toContain("捕獲價");
    expect(el.querySelector('[data-testid="energy-chart"]')).not.toBeNull();
    expect(el.querySelectorAll("rect").length).toBe(24);
  });
});
