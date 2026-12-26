// DOM 環境在 beforeAll 才載入（同 ui.test.tsx 的做法，避免網路磁碟上 worker 啟動逾時）。
import { render } from "preact";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GState, PublicMallState, VentureSpec } from "@coidle/shared";
import { newLogistics } from "../../../../server/src/sim/deep/logistics";
import { VENTURE_TABS, VTabs } from "../../components/VTabs";

let container: HTMLElement;
let Scene: typeof import("./LogisticsScene").LogisticsScene;

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
  ({ LogisticsScene: Scene } = await import("./LogisticsScene"));
  container = document.createElement("div");
  document.body.appendChild(container);
}, 120_000);
afterAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

const props = (v: GState) => ({ s: { level: 6, tick: 0 } as unknown as PublicMallState, spec: {} as VentureSpec, v, vkey: "logistics" });
const base = (): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 });

describe("LogisticsScene", () => {
  it("offers the upgrade for an old venture", () => {
    render(<VTabs vkey="logistics" tabs={VENTURE_TABS.logistics}><Scene {...props(base())} /></VTabs>, container);
    expect(container.textContent).toContain("升級調度系統");
  });
  it("shows tabs for routes, fleet, warehouses and policy for an upgraded venture, and a pending event", async () => {
    const v = base();
    const st = newLogistics();
    st.ev = { id: "cargo_claim", deadline: 99999 };
    v.deep = { logistics: st };
    render(<VTabs vkey="logistics" tabs={VENTURE_TABS.logistics}><Scene {...props(v)} /></VTabs>, container);
    const text = () => container.textContent ?? "";
    const go = async (label: string) => {
      const b = [...container.querySelectorAll("button")].find((x) => x.textContent === label) as HTMLButtonElement;
      b.click();
      await new Promise((r) => setTimeout(r, 0));
    };
    expect(text()).toContain("調度室");
    expect(text()).toContain("貨主提出貨損索賠");
    await go("🗺️ 路線");
    expect(text()).toContain("大阪市內共同配送");
    await go("🚚 車隊");
    expect(text()).toContain("冷凍冷藏車");
    await go("📦 倉庫");
    expect(text()).toContain("常溫倉庫");
    await go("👷 排班保險");
    expect(text()).toContain("預防保養");
    await go("🌱 成長");
    expect(text()).toContain("運輸許可階梯");
    expect(text()).toContain("行車記錄器");
    expect(text()).toContain("長約");
    expect(text()).toContain("需 P6");
  });
});
