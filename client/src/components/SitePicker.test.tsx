import { render } from "preact";
import { act } from "preact/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";

const st = (id: string, name: string, pref: string, tier: string, extra = {}) => ({ id, name, pref, prefName: pref, type: "res", typeName: "住宅", tier, tierName: tier, metro: "none", metroName: "", zoneName: "z", coastal: false, capacity: 1, used: 0, traffic: 1, ...extra });
vi.mock("../api", () => ({ api: { sites: async () => ({ stations: [st("taipei", "台北", "taiwan", "l"), st("nago", "名護", "okinawa", "s", { build: "rail", built: null })] }) } }));
vi.mock("../ui/geomap/GeoMapView", () => ({
  GeoMapView: (p: { land?: unknown; pins: { id: string }[]; onPick: (h: { kind: "pin"; id: string }) => void }) =>
    p.land ? p.pins.map((x) => <i class="area-pin" onClick={() => p.onPick({ kind: "pin", id: x.id })} />) : null,
}));

beforeAll(async () => {
  const { Window } = await import("happy-dom");
  const w = new Window();
  Object.assign(globalThis, { window: w, document: w.document });
});

describe("選站的分區地圖", () => {
  it("切到沖繩看得到圖釘，未通車不能選", async () => {
    const { SitePicker } = await import("./SitePicker");
    const el = document.createElement("div");
    await act(async () => void render(<SitePicker onPick={() => {}} />, el));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    const click = async (text: string) => act(async () => void [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!.click());
    await click("沖繩");
    expect(el.querySelectorAll(".area-pin")).toHaveLength(1);
    await act(async () => void el.querySelector(".area-pin")!.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("click", { bubbles: true })));
    const go = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("尚未通車"));
    expect(go?.disabled).toBe(true);
  });
});
