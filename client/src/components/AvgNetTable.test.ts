import { calendarDay } from "@coidle/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// DOM 環境在 beforeAll 才載入（理由見 ui.test.tsx）
let avgNet: typeof import("./AvgNetTable").avgNet;

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
  ({ avgNet } = await import("./AvgNetTable"));
}, 240_000);

afterAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

describe("日均淨利", () => {
  it("平日假日分開算，照全部日均排序", () => {
    const days = Array.from({ length: 30 }, (_, i) => 20_900 + i);
    const off = days.find((d) => calendarDay(d).offDay)!;
    const work = days.find((d) => !calendarDay(d).offDay)!;
    const rows = avgNet([
      { id: "a", icon: "", name: "甲", days: [{ day: work, net: 100 }, { day: off, net: 300 }] },
      { id: "b", icon: "", name: "乙", days: [{ day: work, net: 500 }] },
      { id: "c", icon: "", name: "沒資料", days: [] },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["b", "a"]);
    expect(rows[1]).toMatchObject({ work: 100, off: 300, all: 200 });
    expect(rows[0]!.off).toBeNull();
  });
});
