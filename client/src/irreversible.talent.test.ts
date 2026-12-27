// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { talentById } from "../../shared/src/game/talent/pool";
import { confirmFor } from "./irreversible";
import "./screens/deep/TalentPanel";

describe("藝人解約確認", () => {
  it("顯示藝人名字，不是 undefined", () => {
    const s = { ventures: { talent: { deep: { talent: { artists: [{ id: "singer-001" }] } } } } } as never;
    const c = confirmFor({ type: "ventureAct", kind: "talent", action: "release", args: { id: "singer-001" } }, s)!;
    expect(JSON.stringify(c)).toContain(talentById("singer-001")!.name);
    expect(JSON.stringify(c)).not.toContain("undefined");
  });
});
