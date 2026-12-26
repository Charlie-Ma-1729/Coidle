import { describe, expect, it } from "vitest";
import { SYSTEM_VENUES, runners, standingsAt, timeline } from "@coidle/shared";
import { RaceRenderer, type SceneInput } from "./renderer";
import { wantedShot, programAt } from "./director";
import { projector, trackOf, v3 } from "./world";

/** 整場比賽每一秒，自動導播的鏡頭裡都要看得到領放馬 */
function misses(venueIndex: number, distance: number, shot?: SceneInput["shot"]): string[] {
  const venue = SYSTEM_VENUES[venueIndex]!;
  const track = trackOf(venue);
  const list = runners(`x-${venue.id}-1`, 12);
  const tl = timeline(list, distance, "turf", 0, 99);
  const r = new RaceRenderer() as unknown as { place(s: SceneInput): { r: { no: number }; pos: { x: number; y: number } }[]; camera(s: SceneInput, p: unknown): { pos: { x: number; y: number; z: number }; target: { x: number; y: number; z: number }; zoom: number } };
  const out: string[] = [];
  for (let t = 3; t < tl.finish[tl.order[0]! - 1]!; t += 2) {
    const s: SceneInput = { track, runners: list, tl, distance, dirt: false, going: 0, night: false, shot: shot ?? wantedShot(programAt(t, tl), tl, track), raceT: t, clock: t, t, follow: null };
    const placed = r.place(s);
    const cam = r.camera(s, placed);
    const pj = projector(cam, 800, 450);
    const lead = placed.find((p) => p.r.no === standingsAt(tl, t)[0])!;
    const q = pj.point(v3(lead.pos.x, lead.pos.y, 1.3));
    if (!q || q[0] < 0 || q[0] > 800 || q[1] < 0 || q[1] > 450 || q[3] < 3) out.push(`${venue.id} ${s.shot} t=${t} ${q ? `${Math.round(q[0])},${Math.round(q[1])} ${q[3].toFixed(1)}px/m` : "鏡頭後"}`);
  }
  return out;
}

describe("鏡頭取景", () => {
  it("自動導播全程看得到領放馬，而且不會小到認不出", () => {
    const bad = SYSTEM_VENUES.flatMap((_, i) => [1400, 2000].flatMap((d) => misses(i, d)));
    expect(bad.slice(0, 25)).toEqual([]);
  });
  it.each(["side", "wide", "corner", "front", "sky", "close"] as const)("手動鏡位 %s", (shot) => {
    const bad = SYSTEM_VENUES.flatMap((_, i) => misses(i, 1600, shot));
    expect(`${bad.length} ${bad.slice(0, 3).join(" | ")}`).toBe("0 ");
  });
});
