// 股東會卡：議案清單、投票、提案、不能提案時的說明。DOM 環境在 beforeAll 才載入（理由同 ui.test.tsx）。
import { render } from "preact";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ResolutionsView, ResolutionView } from "@coidle/shared";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 6; i++) await tick();
};
let ShareholderMeeting: typeof import("./ShareholderMeeting").ShareholderMeeting;
let container: HTMLElement;
const originalFetch = globalThis.fetch;
let calls: { method: string; url: string; body: any }[] = [];

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
  ({ ShareholderMeeting } = await import("./ShareholderMeeting"));
}, 240_000);

afterAll(async () => {
  globalThis.fetch = originalFetch;
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

afterEach(() => {
  if (container) render(null, container);
});

const open: ResolutionView = {
  id: 5,
  mallId: 7,
  kind: "dissolve",
  kindName: "解散集團",
  icon: "🏚️",
  special: true,
  payload: {},
  proposer: 1,
  proposerName: "alice",
  createdAt: Date.now(),
  closesAt: Date.now() + 20 * 3_600_000,
  status: "open",
  closedAt: null,
  note: null,
  yes: 5000,
  no: 1000,
  eligible: 10_300,
  mine: null,
  myShares: 100,
  mineProposal: false,
};
const done: ResolutionView = { ...open, id: 4, kind: "rename", kindName: "集團改名", icon: "🏷️", special: false, payload: { name: "北斗集團" }, status: "passed", note: "贊成過半，決議通過", mine: true };
let view: ResolutionsView;

function stubFetch() {
  calls = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const path = String(url).replace("http://localhost:5173", "");
    calls.push({ method: init?.method ?? "GET", url: path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(view), { status: 200 });
  }) as typeof fetch;
}

async function mount(props: Parameters<typeof ShareholderMeeting>[0]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  render(<ShareholderMeeting {...props} />, container);
  await settle();
}

describe("股東會卡", () => {
  it("顯示進行中與已結案的議案，票數與百分比；可以投贊成／反對", async () => {
    view = { mallId: 7, canPropose: false, proposeBlocked: "提案要持股至少 5%", eligible: 10_300, list: [open, done] };
    stubFetch();
    await mount({ mallId: 7 });
    const text = container.textContent ?? "";
    expect(text).toContain("解散集團");
    expect(text).toContain("特別決議");
    expect(text).toContain("投票中");
    expect(text).toContain("通過");
    expect(text).toContain("北斗集團");
    expect(text).toContain("提案要持股至少 5%"); // 沒有提案權時說明原因
    expect(text).not.toContain("提出議案"); // 不能提案就沒有提案按鈕
    const btns = Array.from(container.querySelectorAll("button"));
    const yes = btns.find((b) => b.textContent?.trim() === "贊成")!;
    expect(yes).toBeTruthy();
    yes.click();
    await settle();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/resolutions/5/vote");
    expect(post?.body).toEqual({ yes: true });
  });

  it("有提案權：選議案類型、填名字、送出；選任管事者只在有成員清單時出現", async () => {
    view = { mallId: 7, canPropose: true, proposeBlocked: null, eligible: 10_300, list: [] };
    stubFetch();
    await mount({ mallId: 7 });
    const opts = Array.from(container.querySelectorAll("select option")).map((o) => o.textContent ?? "");
    expect(opts.some((o) => o.includes("集團改名"))).toBe(true);
    expect(opts.some((o) => o.includes("選任管事者"))).toBe(false);
    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    input.value = "新集團名";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    const submit = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("提出議案"))!;
    submit.click();
    await settle();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/malls/7/resolutions");
    expect(post?.body).toEqual({ kind: "rename", name: "新集團名" });
  });

  it("成員清單給了才能選任管事者", async () => {
    view = { mallId: 7, canPropose: true, proposeBlocked: null, eligible: 10_300, list: [{ ...open, mineProposal: true }] };
    stubFetch();
    await mount({ mallId: 7, members: [{ userId: 2, name: "bob" }] });
    const opts = Array.from(container.querySelectorAll("select option")).map((o) => o.textContent ?? "");
    expect(opts.some((o) => o.includes("選任管事者"))).toBe(true);
    // 我提的議案才有「撤回」
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent?.trim() === "撤回")).toBe(true);
  });

  it("只能選任、又沒有成員名單（股市頁）：不顯示提案表單，改提示到團隊頁", async () => {
    view = { mallId: 7, canPropose: true, proposeBlocked: null, eligible: 10_000, list: [], appointOnly: true };
    stubFetch();
    await mount({ mallId: 7 });
    expect(container.textContent).toContain("團隊頁");
    expect(container.querySelector("select")).toBeNull();
  });

  it("mallOnly（團隊頁）：有集團或有人過半就不顯示；只能選任時只列選任管事者", async () => {
    view = { mallId: 7, canPropose: true, proposeBlocked: null, eligible: 10_000, list: [] };
    stubFetch();
    await mount({ mallId: 7, mallOnly: true, members: [{ userId: 2, name: "bob" }] });
    expect(container.textContent).toBe("");
    view = { ...view, appointOnly: true };
    await mount({ mallId: 7, mallOnly: true, members: [{ userId: 2, name: "bob" }] });
    const opts = Array.from(container.querySelectorAll("select[aria-label='議案類型'] option")).map((o) => o.textContent ?? "");
    expect(opts.length).toBe(1);
    expect(opts[0]).toContain("選任管事者");
    expect(container.querySelector("select[aria-label='被選任的成員']")).toBeTruthy();
  });
});
