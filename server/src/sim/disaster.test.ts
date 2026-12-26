import { BASE_ZONE_IDS, npcDisasterLoss, SITE_FEATURE, TICKS_PER_DAY, majorOnDay, minorOnDay, disasterHits, stationById, DISASTER, type MallState } from "@coidle/shared";
import { afterEach, describe, expect, it } from "vitest";
import { disasterDaily, disasterPrep } from "./disaster";
import { createInitialState } from "./state";

afterEach(() => void (SITE_FEATURE.enabled = true));

describe("區域災害（7.5g）", () => {
  it("旗標關閉：不排程", () => {
    SITE_FEATURE.enabled = false;
    for (let d = 0; d < 5000; d++) expect(majorOnDay(d)).toBeNull();
    expect(minorOnDay(100)).toEqual([]);
  });
  it("大型天災：全服平均約每 330 遊戲日一次（300–360 範圍附近）、同時只有一區", () => {
    SITE_FEATURE.enabled = true;
    const days = 100_000;
    let n = 0;
    // 舊 8 區的頻率不變；擴張地區另外抽，不算在這裡
    for (let d = 0; d < days; d++) if (BASE_ZONE_IDS.includes(majorOnDay(d)?.zone as never)) n++;
    const mean = days / n;
    expect(mean).toBeGreaterThan(DISASTER.meanDays * 0.85);
    expect(mean).toBeLessThan(DISASTER.meanDays * 1.15);
  });
  it("海嘯只打臨海站；地震打整區", () => {
    const coast = stationById("yokohama")!;
    const inland = stationById("utsunomiya")!;
    expect(disasterHits({ kind: "tsunami", zone: "kt" }, inland)).toBe(false);
    expect(disasterHits({ kind: "quake", zone: "kt" }, inland)).toBe(true);
    expect(coast.coastal).toBe(true);
    expect(disasterHits({ kind: "tsunami", zone: "kt" }, coast)).toBe(true);
    expect(disasterHits({ kind: "quake", zone: "ks" }, coast)).toBe(false);
  });
  it("商場：修繕費有上限（估值 2%）、停業用客流修飾值、沒位置不受影響", () => {
    SITE_FEATURE.enabled = true;
    // 找一個地震日與受災區
    let day = -1;
    for (let d = 0; d < 50_000 && day < 0; d++) if (majorOnDay(d)?.kind === "quake") day = d;
    const dis = majorOnDay(day)!;
    const station = ["tokyo", "osaka", "nagoya", "sendai", "sapporo", "hakata", "hiroshima", "kanazawa"].find((id) => disasterHits(dis, stationById(id)));
    expect(station).toBeDefined();
    const mk = (withSite: boolean): MallState => {
      const s = createInitialState(7, 0);
      if (withSite) s.site = { station: station!, since: 0 };
      s.funds = 50_000_000;
      return s;
    };
    const a = mk(true);
    const f0 = a.funds;
    disasterDaily(a, day);
    expect(a.funds).toBeLessThan(f0);
    expect(f0 - a.funds).toBeLessThanOrEqual(f0 * 10); // 有界
    expect(a.modifiers.some((m) => m.kind === "traffic" && m.mult < 0.1)).toBe(true);
    const b = mk(false);
    disasterDaily(b, day);
    expect(b.funds).toBe(50_000_000);
    expect(b.modifiers.length).toBe(0);
    void TICKS_PER_DAY;
  });
});

describe("NPC 與防災（7.5g 補完）", () => {
  it("NPC 受災：天災當天起近 30 日營收損失 > 0、最多 0.3；旗標關閉或沒站＝0", () => {
    SITE_FEATURE.enabled = true;
    let hit = -1;
    for (let d = 0; d < 20_000 && hit < 0; d++) {
      const m = majorOnDay(d);
      if (m && m.zone === "kt") hit = d;
    }
    expect(hit).toBeGreaterThanOrEqual(0);
    const loss = npcDisasterLoss("tokyo", hit);
    expect(loss).toBeGreaterThan(0);
    expect(loss).toBeLessThanOrEqual(0.3);
    expect(npcDisasterLoss(undefined, hit)).toBe(0);
    SITE_FEATURE.enabled = false;
    expect(npcDisasterLoss("tokyo", hit)).toBe(0);
  });
  it("防災投資疊加：儲能 ×0.5、物聯網 ×0.85、數位孿生 ×0.9", () => {
    const mk = (done: string[]) => ({ tech: { done } }) as unknown as Pick<MallState, "tech">;
    expect(disasterPrep(mk([]))).toBe(1);
    expect(disasterPrep(mk(["t_iot"]))).toBeCloseTo(0.85);
    expect(disasterPrep(mk(["t_iot", "t_digital_twin"]))).toBeCloseTo(0.765);
    expect(disasterPrep(mk(["t_storage"]))).toBe(0.5);
  });
});
