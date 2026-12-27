import { describe, expect, it } from "vitest";
import { JOB_BY_ID, jobBlocker, type TalentArtist } from "./talentRules";
import type { GState } from "../ventureKit";

const a = (exp?: Record<string, number>): TalentArtist => ({ id: "voice-001", area: "voice", pop: 60, skill: 80, pot: 80, stamina: 100, morale: 70, loyalty: 60, since: 0, end: 9999, stage: "regular", ...(exp ? { exp } : {}) });
const v = (x: TalentArtist): GState => ({ since: 0, assets: { studio: 1 }, prices: {}, xp: {}, hist: [], profit: 0, deep: { talent: { area: "voice", artists: [x] } } }) as unknown as GState;

describe("作品活動要先有作品", () => {
  it("沒做過作品不能辦見面會與角色歌演唱會；做完就可以", () => {
    for (const id of ["event", "songlive"]) {
      const fresh = a();
      expect(jobBlocker(v(fresh), fresh, JOB_BY_ID[id]!, 100)).toMatch(/要先有作品/);
      const done = a({ game: 1 });
      expect(jobBlocker(v(done), done, JOB_BY_ID[id]!, 100)).toBeNull();
    }
  });
});
