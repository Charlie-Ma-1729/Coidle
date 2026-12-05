import { readFileSync } from "node:fs";
import { COMMAND_NAMES, ROUTE_NAMES, UNKNOWN_ACTION, actionLabel, auditLabel } from "@coidle/shared";
import { describe, expect, it } from "vitest";
import { trackable } from "./services/tracker";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("管理室中文名稱", () => {
  it("每個指令都有中文名", () => {
    const src = read("../../shared/src/game/commands.ts");
    const types = [...src.slice(src.indexOf("export type Command =")).matchAll(/\|\s*\{\s*type: "(\w+)"/g)].map((m) => m[1]!);
    expect(types.length).toBeGreaterThan(90);
    expect(types.filter((t) => !COMMAND_NAMES[t])).toEqual([]);
  });

  it("每個會被追蹤的玩家 API 都有中文名", () => {
    const src = read("./api/routes.ts");
    const missing: string[] = [];
    for (const m of src.matchAll(/app\.(post|put|delete|patch)(?:<[^>]*>)?\(\s*"(\/api\/[^"]+)"/g)) {
      const [, method, route] = m as unknown as [string, string, string];
      if (!trackable(method.toUpperCase(), route)) continue;
      const path = route.slice(5);
      const code = method === "post" ? path : `${method} ${path}`;
      if (!code.includes(":action")) {
        if (!ROUTE_NAMES[code]) missing.push(code);
        continue;
      }
      const rest = src.slice(m.index! + 10);
      const body = rest.slice(0, rest.search(/\n {2}app\.(get|post|put|delete)/));
      for (const a of body.matchAll(/action === "(\w+)"/g)) if (!ROUTE_NAMES[code.replace(":action", a[1]!)]) missing.push(code.replace(":action", a[1]!));
    }
    expect(missing).toEqual([]);
  });

  it("子動作與認不得的代號", () => {
    expect(actionLabel("cmd.resolveInbox")).toBe("回覆客訴／評價");
    expect(actionLabel("cmd.regularAction.gift")).toBe("和常客互動：送小禮");
    expect(actionLabel("cmd.ventureAct.setRates")).toContain("事業操作：");
    expect(actionLabel("cmd.nope")).toBe(UNKNOWN_ACTION);
    expect(auditLabel("mall.flag.failed")).toBe("改功能旗標（失敗）");
  });
});
