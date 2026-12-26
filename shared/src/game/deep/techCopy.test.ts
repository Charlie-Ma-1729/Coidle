import { describe, expect, it } from "vitest";
import { TECH_NEWS, techNews, type TechNewsTopic } from "./techCopy";
import { towerSiteOf } from "../site/ventureLink";
import { BASE_STATIONS as STATIONS } from "../site/stations";
import { stationCapacity } from "../site/site";
import { entitiesOfKind, validateRegistry, worldEntity } from "../world/entities";

describe("科技文案池與登記簿", () => {
  it("登記簿健檢通過；新增的科技企業都在，並連到 5 檔股票之一", () => {
    expect(validateRegistry()).toEqual([]);
    const ids = ["co:hiyori_mobile", "co:minato_tower", "co:shiranui_pos", "co:aizome_secure", "co:hamanasu_fab", "co:narumi_auto", "co:yoitsuki_ec"];
    const stocks = ["g:kagaribi_pay", "g:tsubame_tel", "g:todai_soft", "g:tokai_semi", "g:kuroshio_robotics"];
    for (const id of ids) {
      expect(worldEntity(id), id).toBeTruthy();
      expect(worldEntity(id)!.kin.some((k) => stocks.includes(k.to)), id).toBe(true);
    }
    for (const s of stocks) expect(entitiesOfKind("company").some((c) => c.kin.some((k) => k.to === s)), s).toBe(true);
  });
  it("文案沒有沒解開的 id、每個主題都有句子；挑句子是日期函式；各主題都挑得到", () => {
    const seen = new Set<TechNewsTopic>();
    for (const [topic, lines] of Object.entries(TECH_NEWS)) {
      expect(lines.length, topic).toBeGreaterThanOrEqual(4);
      for (const l of lines) expect(/\b(co|g):[a-z_]+/.test(l), l).toBe(false);
    }
    for (let d = 20000; d < 20800; d++) {
      const a = techNews(d, { buys: 1, coastal: true });
      expect(techNews(d, { buys: 1, coastal: true })).toEqual(a);
      seen.add(a.topic);
    }
    expect([...seen].sort()).toEqual(["calm", "chips", "coast", "ecpeak", "fiscal", "travel"]);
  });
});

describe("基地台的位置連動", () => {
  it("沒有位置＝中性；訂閱戶倍率容量加權平均為 1；海邊站維護費較高、大站訂閱戶較多", () => {
    expect(towerSiteOf(undefined)).toEqual({ subMult: 1, upkeepMult: 1 });
    let sum = 0;
    let w = 0;
    for (const st of STATIONS) {
      const cap = stationCapacity(st);
      sum += towerSiteOf({ station: st.id }).subMult * cap;
      w += cap;
    }
    expect(sum / w).toBeCloseTo(1, 5);
    const coast = STATIONS.find((s) => s.coastal)!;
    const inland = STATIONS.find((s) => !s.coastal)!;
    expect(towerSiteOf({ station: coast.id }).upkeepMult).toBeGreaterThan(towerSiteOf({ station: inland.id }).upkeepMult);
    const xl = STATIONS.find((s) => s.tier === "xl" && s.type === "biz");
    const sm = STATIONS.find((s) => s.tier === "s" && s.type === "tour");
    if (xl && sm) expect(towerSiteOf({ station: xl.id }).subMult).toBeGreaterThan(towerSiteOf({ station: sm.id }).subMult);
  });
});
