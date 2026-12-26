// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render } from "preact";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { emptyAds } from "../../../../shared/src/game/deep/adsData";
import { AdsScene, defaultAlloc } from "./AdsScene";
import { VENTURE_TABS, VTabs } from "../../components/VTabs";

const base = (deep?: object): GState => ({ since: 0, assets: { screens: 4, studio: 1 }, prices: {}, xp: {}, hist: [], profit: 0, cash: 1e8, deep: deep ? { ads: deep } : undefined });
const mount = (v: GState): HTMLElement => {
  const el = document.createElement("div");
  render(<VTabs vkey="ads" tabs={VENTURE_TABS.ads}><AdsScene s={{ tick: 288 * 20000, level: 6, funds: 1e8, modifiers: [] } as unknown as PublicMallState} spec={{} as VentureSpec} v={v} vkey="ads" /></VTabs>, el);
  return el;
};

describe("AdsScene", () => {
  it("offers an upgrade for legacy ventures", () => {
    expect(mount(base()).textContent).toContain("升級為媒體網");
  });
  it("shows leads with a default allocation limited to boards owned", async () => {
    const a = emptyAds(19990);
    a.leads.push({ id: "L1", advertiser: "g:asagiri_foods", objective: "traffic", budget: 50000, termDays: 7, want: { screens: 9, foodcourt: 2 }, eagerness: 0.6, expireDay: 20003 });
    const v = base(a);
    expect(defaultAlloc(a, v.assets, a.leads[0]!)).toEqual({ screens: 4 });
    const el = mount(v);
    expect(el.textContent).toContain("街景");
    (Array.from(el.querySelectorAll("button")).find((b) => b.textContent?.startsWith("📋 案件合約")) as HTMLButtonElement).click();
    await Promise.resolve();
    const t = el.textContent!;
    expect(t).toContain("朝霧フーズ");
    expect(t).toContain("簽約");
  });
});
