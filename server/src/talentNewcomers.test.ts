import { describe, expect, it } from "vitest";
import { dayOfYmd } from "@coidle/shared";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";
import { activeAt, poolOf, talentById } from "../../shared/src/game/talent/pool";
import { profileOf, retireDayOf } from "../../shared/src/game/deep/talentProfile";
import { newcomerList, TalentNewcomerService } from "./world/talentNewcomers";

const NOW = Date.UTC(2040, 0, 1);

describe("新人補充", () => {
  it("人不夠才生成；不合格與自審剔除的不上線；下架後不再出現在徵選", async () => {
    const repo = new Repo(openDb(":memory:"));
    const replies: unknown[] = [
      {
        people: [
          { i: 1, name: "星野汐里", kana: "ほしの しおり", persona: "說話輕聲細語，開口唱歌卻很有爆發力。" },
          { i: 2, name: "亂填", kana: "", persona: "短" },
          { i: 3, name: "霧島颯汰", kana: "きりしま そうた", persona: "看起來漫不經心，練習時比誰都認真。" },
        ],
      },
      { reject: [2] },
    ];
    const svc = new TalentNewcomerService(repo, { ask: async () => replies.shift() ?? null }, () => dayOfYmd(2040, 1, 1), () => NOW);
    expect(svc.short()).toBeDefined(); // 2040 年很多人已經引退
    const before = poolOf("singer").length;
    const n = await svc.fill("singer");
    expect(n).toBe(1); // 第 2 筆格式不合、第 3 筆被自審剔除
    const list = newcomerList(repo);
    expect(list.length).toBe(n);
    expect(poolOf("singer").length).toBe(before + n);
    for (const p of list) {
      expect(talentById(p.id)!.name).toBe(p.name);
      expect(activeAt(p.id, dayOfYmd(2040, 1, 1))).toBe(true);
      expect(profileOf(p.id, dayOfYmd(2040, 6, 1))!.age).toBeLessThan(24);
      expect(retireDayOf(p.id)).toBeGreaterThan(dayOfYmd(2050, 1, 1));
      repo.hideTalentNewcomer(p.id);
    }
    svc.load();
    expect(poolOf("singer").length).toBe(before);
  });
});
