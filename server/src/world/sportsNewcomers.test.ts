import { describe, expect, it } from "vitest";
import { checkProspect } from "./sportsNewcomers";

describe("新人球員檢查", () => {
  it("格式、潛力字眼、重複都擋下", () => {
    expect(checkProspect({ name: "朝霧 颯真", persona: "練完球會自己整理場地" }, [])).toBeNull();
    expect(checkProspect({ name: "朝霧颯真", persona: "練完球會自己整理場地" }, [])).not.toBeNull();
    expect(checkProspect({ name: "朝霧 颯真", persona: "十年一遇的天才打者" }, [])).not.toBeNull();
    expect(checkProspect({ name: "朝霧 颯真", persona: "練完球會自己整理場地" }, [{ name: "朝霧 颯真", persona: "" }])).not.toBeNull();
  });
});
