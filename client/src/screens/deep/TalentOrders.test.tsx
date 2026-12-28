// 事務所畫面要看得到施工中的練習室／錄音室（DOM 環境寫法同 ui.test.tsx）
import { render } from "preact";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, SPECS, STARTER_QUESTS, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "../../../../server/src/sim";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

/** 開了藝人事務所、下單蓋一間錄音室 */
function ordered(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "talent" });
  s = apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 20_000_000_000 });
  s = apply(s, { type: "ventureAct", kind: "talent", action: "setSpecialty", args: { area: "singer" } });
  return apply(s, { type: "ventureAct", kind: "talent", action: "buildFacility", args: { id: "studio" } });
}

const tick = () => new Promise((r) => setTimeout(r, 0));
let container: HTMLElement;

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
}, 240_000);

afterAll(async () => {
  render(null, container);
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

describe("藝人事務所：施工中訂單", () => {
  it("主畫面與設施卡都看得到，達上限停用「＋1」", async () => {
    const s = ordered();
    const v = (s.ventures as Record<string, GState>).talent!;
    const { TalentPanel } = await import("./TalentPanel");
    container = document.createElement("div");
    document.body.appendChild(container);
    render(<TalentPanel s={s} v={v} vkey="talent" spec={SPECS.talent!} common={null} tender={null} />, container);
    await tick();
    expect(container.querySelector(".tg > .vg-orders")!.textContent).toMatch(/錄音室　剩 60 天/);

    const room = Array.from(container.querySelectorAll<HTMLButtonElement>(".tg-room")).find((b) => b.textContent!.includes("錄音室"))!;
    room.click();
    await tick();
    const panel = container.querySelector(".tg-panel")!;
    expect(panel.textContent).toContain("施工中 1");
    expect(panel.textContent).toContain("剩 60 天");
  }, 60_000);
});
