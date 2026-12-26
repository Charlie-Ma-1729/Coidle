import { describe, expect, it } from "vitest";
import { artistNews, artistPost, type ArtistTalk } from "./artistTalk";

const a: ArtistTalk = { key: "1:talent:x", agency: "v:1:talent", agencyName: "町角事務所", name: "早瀬 恭介", persona: "抒情歌手", area: "歌手", job: null, done: 0, tired: false, morale: 70, pop: 20, mallKey: "m:1", tag: "biz:g1" };

describe("町聲上的藝人", () => {
  it("第一次只記現況；之後簽約、開工、收工、退社各算一則", () => {
    const first = artistNews(null, [a]);
    expect(first.items).toEqual([]);
    const start = artistNews(first.next, [{ ...a, job: "現場演唱" }]);
    expect(start.items.map((x) => x.moment)).toEqual(["start"]);
    const done = artistNews(start.next, [{ ...a, done: 1 }]);
    expect(done.items).toMatchObject([{ moment: "done", job: "現場演唱" }]);
    expect(artistNews(done.next, []).items.map((x) => x.moment)).toEqual(["left"]);
    expect(artistNews({}, [a]).items.map((x) => x.moment)).toEqual(["joined"]);
  });

  it("貼文帶名字的 hashtag，粉絲回應不重複", () => {
    const p = artistPost({ key: a.key, moment: "done", who: a, job: "現場演唱" }, () => 0.9);
    expect(p.text).toContain("#早瀬恭介");
    expect(p.text).toContain("現場演唱");
    expect(new Set(p.replies.map((r) => r.text)).size).toBe(p.replies.length);
    expect(p.text).not.toContain("{");
  });
});
