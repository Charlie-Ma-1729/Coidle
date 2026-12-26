import { afterAll, beforeAll, describe, expect, it } from "vitest";

// DOM 環境在 beforeAll 才載入（理由見 ui.test.tsx）
let store: typeof import("../store");
let faces: typeof import("./socialFaces");

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
  store = await import("../store");
  faces = await import("./socialFaces");
}, 240_000);

afterAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

describe("事業畫面的發言身分", () => {
  it("只能是當前事業或個人帳號，切不到別的事業或集團", () => {
    const { actingAs, actingKey } = faces;
    store.mallId.value = 12;
    store.state.value = { group: { name: "g" } } as never;
    store.groupPage.value = "food";
    actingAs.value = null;
    expect(actingKey()).toBe("v:12:food");
    actingAs.value = { key: "g:12", name: "集團", mall: 12 };
    expect(actingKey()).toBe("v:12:food");
    actingAs.value = { key: "v:12:tech", name: "科技", mall: 12 };
    expect(actingKey()).toBe("v:12:food");
    actingAs.value = { key: "u:3", name: "我", mall: 12 };
    expect(actingKey()).toBe("u:3");
    // 集團首頁照舊
    store.groupPage.value = "home";
    actingAs.value = { key: "g:12", name: "集團", mall: 12 };
    expect(actingKey()).toBe("g:12");
  });
});
