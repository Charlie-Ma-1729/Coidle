// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render } from "preact";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { emptyAds } from "../../../../shared/src/game/deep/adsData";
import { AdsScene } from "./AdsScene";
import { VENTURE_TABS, VTabs } from "../../components/VTabs";

const mountTab = async (a: ReturnType<typeof emptyAds>, label: string): Promise<string> => {
  const v: GState = { since: 0, assets: { screens: 4, studio: 1 }, prices: {}, xp: {}, hist: [], profit: 0, cash: 1e8, deep: { ads: a } };
  const el = document.createElement("div");
  render(<VTabs vkey="ads" tabs={VENTURE_TABS.ads}><AdsScene s={{ tick: 288 * 20000, level: 6, funds: 1e8, modifiers: [] } as unknown as PublicMallState} spec={{} as VentureSpec} v={v} vkey="ads" /></VTabs>, el);
  (Array.from(el.querySelectorAll("button")).find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement).click();
  await Promise.resolve();
  return el.textContent!;
};

describe("AdsScene growth tabs", () => {
  it("shows the stage upgrade card, tech tree and goals", async () => {
    const a = emptyAds(19990);
    a.score = 200;
    a.tech = ["cms"];
    a.research = { id: "led_hi", doneDay: 20002 };
    a.goals = { day: 20000, ids: ["d_guar", "d_sign", "d_quiet"], done: ["d_sign"], week: 2857, wids: ["w_sat", "w_fill"], wdone: [] };
    a.ach = { first: 19995 };
    const t = await mountTab(a, "🌱 成長目標");
    expect(t).toContain("付費升階");
    expect(t).toContain("高亮度面板");
    expect(t).toContain("研發中");
    expect(t).toContain("今日交付達保證");
    expect(t).toContain("初次上檔");
  });
  it("shows the schedule with queued and running contracts", async () => {
    const a = emptyAds(19990);
    a.contracts.push({ id: "C1", advertiser: "g:asagiri_foods", objective: "traffic", startDay: 19998, endDay: 20010, alloc: { screens: 2 }, billing: "flat", fee: 1000, cpm: 0, guaranteed: 0, cap: 5000, expected: 1000, term: 12, delivered: 0, owed: 0, paid: 0, sat: 60, lowDays: 0, mask: 3 } as never);
    const t = await mountTab(a, "🗓️ 檔期表");
    expect(t).toContain("朝霧フーズ");
  });
  it("shows the report with history", async () => {
    const a = emptyAds(19990);
    a.hist = Array.from({ length: 10 }, (_, i) => ({ day: 19990 + i, rev: 100000 + i * 1000, cost: 60000, imp: 5000, fill: 0.6, sat: 1, csat: 70 }));
    const t = await mountTab(a, "📋 案件合約");
    expect(t).toContain("近 7 天");
    expect(t).toContain("客戶集中度");
  });
});
