// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeoMapProps } from "../../ui/geomap/types";

// Pixi 在 happy-dom 裡沒有畫布：用假的地圖元件記下收到的資料
const mapProps: { last?: GeoMapProps } = {};
vi.mock("../../ui/geomap/GeoMapView", () => ({ GeoMapView: (p: GeoMapProps) => { mapProps.last = p; return <div data-testid="geomap" />; } }));
import { render } from "preact";
import { setDest } from "../../../../shared/src/game/deep/energyCore";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { energyDaily, initEnergyDeep, siteApply, unitBuild, type EnergyEnv } from "../../../../shared/src/game/deep/energyCore";
import { EnergyScene } from "./EnergyScene";
import { VENTURE_TABS, VTabs } from "../../components/VTabs";

const base = (deep?: object): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, cash: 1e8, deep: deep ? { energy: deep } : undefined });
const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) render(null, el); // 卸載：場景有計時器，不卸會一直重畫、蓋掉後面測試記下的地圖資料
});
const mount = (v: GState): HTMLElement => {
  const el = document.createElement("div");
  mounted.push(el);
  render(<VTabs vkey="energy" tabs={VENTURE_TABS.energy}><EnergyScene s={{ tick: 288 * 20000, level: 6, funds: 1e8 } as unknown as PublicMallState} spec={{} as VentureSpec} v={v} vkey="energy" /></VTabs>, el);
  return el;
};
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
const openReport = async (el: HTMLElement): Promise<void> => {
  [...el.querySelectorAll("button")].find((b) => b.textContent === "📋 場址合約")!.click();
  await tick();
};
const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

describe("EnergyScene", () => {
  it("舊電力事業（沒有深度狀態）顯示說明、不壞", () => {
    const el = mount(base());
    expect(el.textContent).toContain("簡易經營");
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
  it("電力地圖：用電力管內上色、50／60Hz 分界、缺電與送電資料；點管內出現缺口與送電、候選場址", async () => {
    const e = initEnergyDeep();
    e.rank = 3;
    let cash = 1e10;
    const env: EnergyEnv = { seed: 1, salt: 9, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 4 }, START);
    for (let d = START; d < START + 30; d++) energyDaily(e, env, d);
    expect(setDest(e, { site: "s_koga", area: "tokyo" }, START + 30)).toBeNull();
    const el = mount(base(e));
    [...el.querySelectorAll("button")].find((x) => x.textContent === "⚡ 電廠")!.click();
    await tick();
    expect(el.querySelector('[data-testid="geomap"]')).not.toBeNull();
    const p = mapProps.last!;
    expect(p.groupBy).toBe("power");
    expect(p.choropleth?.scale).toBe("shortage");
    expect(Object.keys(p.choropleth!.values).length).toBe(10);
    expect(p.layers?.freqLine).toBe(true);
    expect(p.pins!.filter((x) => x.id.startsWith("area:")).length).toBe(10);
    expect(p.pins!.some((x) => x.id === "own:s_koga" && !x.dim)).toBe(true);
    expect(p.pins!.some((x) => x.id.startsWith("cand:") && x.dim && x.icon === "drill")).toBe(true);
    expect(p.links!.some((l) => l.id.startsWith("ic:") && l.mover === "bolt")).toBe(true);
    expect(p.links!.some((l) => l.id === "send:s_koga")).toBe(true); // 我的送電
    expect(p.links!.some((l) => l.label?.includes("周波數變換"))).toBe(true);
    // 點東京管內
    p.onPick!({ kind: "region", group: "power", id: "tokyo", pref: "tokyo" });
    await tick();
    const t = el.textContent!;
    expect(t).toContain("東京電力管內");
    expect(t).toContain("缺口");
    expect(t).toContain("取消送電"); // 已經送到這裡
    // 點九州：候選場址（日向灘、九重）與條件
    p.onPick!({ kind: "region", group: "power", id: "kyushu", pref: "fukuoka" });
    await tick();
    const k = el.textContent!;
    expect(k).toContain("日向灘の沿岸太陽光");
    expect(k).toContain("日照");
    expect(k).toContain("進入費");
  });
  it("營運與成長分頁：研發、維護、避險、目標與成就；有事件時最上面出現事件卡", async () => {
    const e = initEnergyDeep();
    e.rank = 4;
    let cash = 1e10;
    const env: EnergyEnv = { seed: 1, salt: 9, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 4 }, START);
    for (let d = START; d < START + 40; d++) energyDaily(e, env, d);
    e.ev = { id: "heat", day: START + 40, deadline: START + 42 };
    const el = mount(base(e));
    await tick();
    expect(el.querySelector('[data-testid="energy-event"]')?.textContent).toContain("全力放電");
    [...el.querySelectorAll("button")].find((b) => b.textContent === "🌱 營運成長")!.click();
    await tick();
    const t = el.textContent!;
    expect(t).toContain("高效率面板包");
    expect(t).toContain("設備磨耗");
    expect(t).toContain("古賀原遊休地");
    expect(el.querySelector('[data-testid="energy-hedge"]')).not.toBeNull();
    expect(t).toContain("今日目標");
    expect(t).toContain("第一度電");
  });
});
